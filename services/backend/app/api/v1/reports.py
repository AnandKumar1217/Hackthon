import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_roles
from app.core.rate_limit import enforce_rate_limit
from app.core.storage import get_storage_backend, validate_media_bytes
from app.models import (
    CitizenReport,
    Incident,
    IncidentEvidence,
    IncidentReport,
    MediaAsset,
    Notification,
    User,
    UserConsent,
    UserRole,
    Ward,
)
from app.schemas import ReportCreateRequest, ReportUpdateRequest
from app.services.incident_service import (
    CATEGORY_DEFAULT_DEPT,
    build_initial_assessments,
    fuzz_public_coordinate,
    next_reference_code,
    record_event_and_audit,
)
from app.services.ws_manager import ws_manager

router = APIRouter(prefix="/reports", tags=["Citizen Reports"])


def _serialize_report(db: Session, r: CitizenReport, include_private: bool = False) -> dict:
    link = db.scalar(select(IncidentReport).where(IncidentReport.report_id == r.id))
    inc = db.get(Incident, link.incident_id) if link else None
    ward = db.get(Ward, r.ward_id) if r.ward_id else None
    assets = db.scalars(select(MediaAsset).where(MediaAsset.report_id == r.id)).all()

    return {
        "id": str(r.id),
        "reference_code": r.reference_code,
        "incident_id": str(inc.id) if inc else None,
        "incident_reference_code": inc.reference_code if inc else None,
        "reporter_user_id": str(r.reporter_user_id) if (include_private and r.reporter_user_id) else None,
        "reporter_display_name": r.reporter_display_name if include_private else "Verified Citizen",
        "category": r.category,
        "title": r.title,
        "description": r.description,
        "ward_id": str(r.ward_id) if r.ward_id else None,
        "ward_code": ward.code if ward else None,
        "ward_name": ward.name if ward else "Bengaluru",
        "address_label": r.address_label,
        "latitude": r.latitude if include_private else fuzz_public_coordinate(r.latitude),
        "longitude": r.longitude if include_private else fuzz_public_coordinate(r.longitude),
        "location_accuracy_meters": r.location_accuracy_meters,
        "location_source": r.location_source,
        "map_x": r.map_x,
        "map_y": r.map_y,
        "voice_transcript": r.voice_transcript,
        "consent_given": r.consent_given,
        "submission_source": r.submission_source,
        "status": r.report_status,
        "reported_at": r.reported_at.isoformat(),
        "evidence": [
            {
                "id": str(a.id),
                "type": a.media_type,
                "mime_type": a.mime_type,
                "url": a.inline_data_uri or (f"/api/v1/media/{a.id}" if a.storage_key else None),
                "caption": a.caption,
                "captured_at": a.captured_at.isoformat(),
                "is_simulated_asset": a.is_simulated_asset,
            }
            for a in assets
        ],
    }


@router.post("", status_code=status.HTTP_201_CREATED)
async def submit_report(
    payload: ReportCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, limit_override=20 if current_user.is_guest else 60)

    # Idempotency check
    if payload.idempotency_key:
        existing = db.scalar(
            select(CitizenReport).where(CitizenReport.idempotency_key == payload.idempotency_key)
        )
        if existing:
            return _serialize_report(db, existing, include_private=True)

    ward = None
    if payload.ward_id:
        ward = db.get(Ward, payload.ward_id)
    if not ward and payload.ward_code:
        ward = db.scalar(select(Ward).where(Ward.code == payload.ward_code))
    if not ward:
        ward = db.scalar(select(Ward))
    if not ward:
        raise HTTPException(status_code=400, detail="No ward geometry configured.")

    rep_ref = next_reference_code(db, "FG-REP-2026", CitizenReport)
    report = CitizenReport(
        reference_code=rep_ref,
        reporter_user_id=current_user.id,
        reporter_display_name=current_user.full_name,
        category=payload.category,
        title=payload.title.strip(),
        description=payload.description.strip(),
        ward_id=ward.id,
        address_label=payload.address_label.strip(),
        latitude=payload.latitude,
        longitude=payload.longitude,
        location_accuracy_meters=payload.location_accuracy_meters,
        location_source=payload.location_source,
        map_x=payload.map_x,
        map_y=payload.map_y,
        voice_transcript=payload.voice_transcript.strip() if payload.voice_transcript else None,
        consent_given=payload.consent_given,
        submission_source=payload.submission_source,
        idempotency_key=payload.idempotency_key,
        report_status="REPORTED",
    )
    db.add(report)
    db.flush()

    db.add(
        UserConsent(
            user_id=current_user.id,
            consent_type="flood_report_submission",
            granted=True,
            ip_address=request.client.host if request.client else None,
        )
    )

    severity = payload.estimated_severity_hint or (
        "critical"
        if payload.category in ("underpass_submersion", "lake_swd_breach")
        else "high"
        if payload.category in ("basement_flooding", "drain_overflow")
        else "medium"
    )

    inc_ref = next_reference_code(db, "INC-BLR-2026", Incident)
    incident = Incident(
        reference_code=inc_ref,
        title=payload.title.strip(),
        summary=payload.description.strip(),
        category=payload.category,
        severity=severity,
        status="REPORTED",
        ward_id=ward.id,
        address_label=payload.address_label.strip(),
        latitude=payload.latitude,
        longitude=payload.longitude,
        public_latitude=fuzz_public_coordinate(payload.latitude),
        public_longitude=fuzz_public_coordinate(payload.longitude),
        map_x=payload.map_x,
        map_y=payload.map_y,
        elevation_meters=ward.elevation_meters,
        recommended_department_code=CATEGORY_DEFAULT_DEPT.get(payload.category, "BBMP_SWD"),
        jurisdiction_confidence=0.81,
        jurisdiction_requires_verification=True,
        is_demo_data=True,
    )
    db.add(incident)
    db.flush()

    db.add(IncidentReport(incident_id=incident.id, report_id=report.id, linked_by_user_id=current_user.id))

    if payload.inline_photo_data_uri:
        is_sim = payload.inline_photo_data_uri.startswith("data:image/svg+xml")
        asset = MediaAsset(
            report_id=report.id,
            uploaded_by_user_id=current_user.id,
            media_type="photo",
            mime_type="image/svg+xml" if is_sim else "image/jpeg",
            byte_size=len(payload.inline_photo_data_uri),
            storage_backend="inline",
            inline_data_uri=payload.inline_photo_data_uri,
            caption=payload.photo_caption or f"Citizen capture — {payload.address_label}",
            is_simulated_asset=is_sim,
        )
        db.add(asset)
        db.flush()
        db.add(
            IncidentEvidence(
                incident_id=incident.id,
                media_asset_id=asset.id,
                source_report_id=report.id,
                evidence_type="photo",
                caption=asset.caption,
                added_by_role="CITIZEN",
            )
        )

    build_initial_assessments(
        db,
        incident=incident,
        ward=ward,
        severity=severity,
        category=payload.category,
        linked_report_count=1,
    )

    record_event_and_audit(
        db,
        incident_id=incident.id,
        report_id=report.id,
        actor=current_user,
        actor_name=current_user.full_name,
        actor_role="CITIZEN",
        event_type="report_submitted",
        title="Citizen Report Submitted",
        description=f"{rep_ref} filed in {ward.name} ({payload.address_label}).",
        audit_action="CITIZEN_REPORT_CREATED",
        target_id=inc_ref,
        is_public_to_citizen=True,
    )

    db.add(
        Notification(
            recipient_scope="authority",
            category="dispatch_alert",
            severity=severity,
            title=f"New Citizen Report: {ward.name}",
            message=f"{rep_ref} created incident {inc_ref} awaiting triage.",
            ward_id=ward.id,
            incident_id=incident.id,
            is_forecast_advisory=False,
        )
    )

    db.commit()
    db.refresh(report)

    await ws_manager.broadcast_event(
        "incident.created",
        {
            "incident_id": str(incident.id),
            "reference_code": inc_ref,
            "report_id": str(report.id),
            "ward_name": ward.name,
            "severity": severity,
            "fpi_score": incident.fpi_score,
        },
        authority_only=True,
    )

    return _serialize_report(db, report, include_private=True)


@router.get("/mine")
def get_my_reports(
    limit: int = Query(default=25, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(CitizenReport)
        .where(
            CitizenReport.reporter_user_id == current_user.id,
            CitizenReport.deleted_at.is_(None),
        )
        .order_by(CitizenReport.reported_at.desc())
    )
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.limit(limit).offset(offset)).all()
    return {
        "items": [_serialize_report(db, r, include_private=True) for r in rows],
        "meta": {"total": total, "limit": limit, "offset": offset},
    }


@router.get("")
def list_reports(
    status_filter: str | None = Query(default=None, alias="status"),
    ward_id: uuid.UUID | None = None,
    q: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    is_authority = current_user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    stmt = select(CitizenReport).where(CitizenReport.deleted_at.is_(None))
    if not is_authority:
        # Citizens can only query their own full reports via /reports
        stmt = stmt.where(CitizenReport.reporter_user_id == current_user.id)
    if status_filter:
        stmt = stmt.where(CitizenReport.report_status == status_filter)
    if ward_id:
        stmt = stmt.where(CitizenReport.ward_id == ward_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            CitizenReport.title.ilike(like)
            | CitizenReport.reference_code.ilike(like)
            | CitizenReport.address_label.ilike(like)
        )
    stmt = stmt.order_by(CitizenReport.reported_at.desc())
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.limit(limit).offset(offset)).all()
    return {
        "items": [_serialize_report(db, r, include_private=True) for r in rows],
        "meta": {"total": total, "limit": limit, "offset": offset},
    }


@router.get("/{report_id}")
def get_report(
    report_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    report = db.get(CitizenReport, report_id)
    if not report or report.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Report not found.")
    is_authority = current_user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    if not is_authority and report.reporter_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to view this private report.")
    return _serialize_report(db, report, include_private=True)


@router.patch("/{report_id}")
def update_report(
    report_id: uuid.UUID,
    payload: ReportUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    report = db.get(CitizenReport, report_id)
    if not report or report.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Report not found.")
    if report.reporter_user_id != current_user.id and current_user.role not in {
        UserRole.OPERATOR,
        UserRole.ADMIN,
    }:
        raise HTTPException(status_code=403, detail="Cannot edit another user's report.")
    if payload.title is not None:
        report.title = payload.title.strip()
    if payload.description is not None:
        report.description = payload.description.strip()
    if payload.address_label is not None:
        report.address_label = payload.address_label.strip()
    db.commit()
    return _serialize_report(db, report, include_private=True)


@router.post("/{report_id}/media", status_code=status.HTTP_201_CREATED)
async def upload_report_media(
    report_id: uuid.UUID,
    file: UploadFile = File(...),
    caption: str = Form(default="Citizen uploaded photo"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    report = db.get(CitizenReport, report_id)
    if not report or report.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Report not found.")
    is_authority = current_user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    if not is_authority and report.reporter_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to attach media to this report.")

    raw_bytes = await file.read()
    mime_type = validate_media_bytes(raw_bytes, file.content_type or "")
    storage = get_storage_backend()
    key, size = storage.save(raw_bytes, mime_type, folder="reports")

    asset = MediaAsset(
        report_id=report.id,
        uploaded_by_user_id=current_user.id,
        media_type="video" if mime_type.startswith("video/") else "photo",
        mime_type=mime_type,
        byte_size=size,
        storage_backend="local",
        storage_key=key,
        caption=caption[:240],
        is_simulated_asset=False,
    )
    db.add(asset)
    db.flush()

    link = db.scalar(select(IncidentReport).where(IncidentReport.report_id == report.id))
    if link:
        db.add(
            IncidentEvidence(
                incident_id=link.incident_id,
                media_asset_id=asset.id,
                source_report_id=report.id,
                evidence_type=asset.media_type,
                caption=asset.caption,
                added_by_role=current_user.role.value,
            )
        )
    db.commit()

    return {
        "id": str(asset.id),
        "mime_type": asset.mime_type,
        "byte_size": asset.byte_size,
        "url": f"/api/v1/media/{asset.id}",
        "caption": asset.caption,
    }
