import asyncio
from datetime import datetime, timezone
import re
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.dependencies import get_current_user, require_roles
from app.core.rate_limit import enforce_rate_limit
from app.core.storage import (
    compute_evidence_sha256,
    create_privacy_blurred_copy,
    get_storage_backend,
    strip_image_exif,
    validate_media_bytes,
)
from app.models import (
    CitizenReport,
    Incident,
    IncidentEvidence,
    IncidentReport,
    MediaAsset,
    Notification,
    OfflineSubmissionMetadata,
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
from app.intelligence.duplicates.image_similarity import compute_dhash
from app.intelligence.pipeline import run_intelligence_pipeline_background
from app.security.guards import inspect_svg_payload_safety
from app.security.monitoring import record_security_event
from app.services.ws_manager import ws_manager
from app.sprint.crowd_corroboration import crowd_corroboration_service
from app.sprint.evidence_authenticity import (
    evidence_authenticity_service,
    extract_safe_exif_summary,
)
from app.sprint.route_and_rainfall import road_resolution_service

router = APIRouter(prefix="/reports", tags=["Citizen Reports"])

_ALLOWED_DATA_URI_RE = re.compile(
    r"^data:image/(jpeg|jpg|png|webp|svg\+xml)(;charset=utf-8|;utf8|;base64)?,",
    re.IGNORECASE,
)


def _validate_inline_photo_data_uri(uri: str) -> str:
    cleaned = uri.strip()
    if len(cleaned) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Inline photo exceeds 5 MB limit.")
    m = _ALLOWED_DATA_URI_RE.match(cleaned)
    if not m:
        raise HTTPException(status_code=400, detail="Unsupported inline image format.")
    if "svg" in m.group(1).lower():
        inspect_svg_payload_safety(cleaned)
    return cleaned


def _serialize_reports_batch(db: Session, reports: list[CitizenReport], include_private: bool = False) -> list[dict]:
    if not reports:
        return []
    rep_ids = [r.id for r in reports]
    links = db.scalars(select(IncidentReport).where(IncidentReport.report_id.in_(rep_ids))).all()
    link_by_rep = {l.report_id: l.incident_id for l in links}
    inc_ids = set(link_by_rep.values())
    incs_by_id = (
        {i.id: i for i in db.scalars(select(Incident).where(Incident.id.in_(inc_ids))).all()}
        if inc_ids
        else {}
    )
    ward_ids = {r.ward_id for r in reports if r.ward_id}
    wards_by_id = (
        {w.id: w for w in db.scalars(select(Ward).where(Ward.id.in_(ward_ids))).all()}
        if ward_ids
        else {}
    )
    assets_by_rep: dict[uuid.UUID, list[MediaAsset]] = {rid: [] for rid in rep_ids}
    for a in db.scalars(select(MediaAsset).where(MediaAsset.report_id.in_(rep_ids))).all():
        assets_by_rep[a.report_id].append(a)

    out = []
    for r in reports:
        inc = incs_by_id.get(link_by_rep.get(r.id))
        ward = wards_by_id.get(r.ward_id) if r.ward_id else None
        assets = assets_by_rep.get(r.id, [])
        out.append(
            {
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
                "client_captured_at": r.client_captured_at.isoformat() if r.client_captured_at else None,
                "original_observation_at": (r.client_captured_at or r.reported_at).isoformat(),
                "observation_freshness_status": (
                    "DELAYED_OFFLINE_EVIDENCE" if r.is_delayed_offline_submission else "LIVE_SUBMISSION"
                ),
                "is_delayed_offline_submission": bool(r.is_delayed_offline_submission),
                "snapped_road_name": r.snapped_road_name,
                "snapping_confidence": r.snapping_confidence,
                "snapping_status": r.snapping_status,
                "evidence": [
                    {
                        "id": str(a.id),
                        "type": a.media_type,
                        "mime_type": a.mime_type,
                        "url": a.inline_data_uri or (f"/api/v1/media/{a.id}" if a.storage_key else None),
                        "caption": a.caption,
                        "captured_at": a.captured_at.isoformat(),
                        "capture_source": a.capture_source,
                        "is_simulated_asset": a.is_simulated_asset,
                    }
                    for a in assets
                ],
            }
        )
    return out


def _serialize_report(db: Session, r: CitizenReport, include_private: bool = False) -> dict:
    return _serialize_reports_batch(db, [r], include_private=include_private)[0]


@router.post("", status_code=status.HTTP_201_CREATED)
async def submit_report(
    payload: ReportCreateRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, limit_override=20 if current_user.is_guest else 60)

    # Idempotency check scoped strictly to current reporter (prevents cross-user lookup leaks)
    if payload.idempotency_key:
        existing = db.scalar(
            select(CitizenReport).where(CitizenReport.idempotency_key == payload.idempotency_key)
        )
        if existing:
            if existing.reporter_user_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Idempotency key conflict.",
                )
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
    now_utc = datetime.now(timezone.utc)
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
        client_captured_at=payload.client_captured_at,
        is_delayed_offline_submission=payload.is_delayed_offline_submission,
        report_status="REPORTED",
    )
    db.add(report)
    db.flush()

    road_resolution_service.resolve_and_record(
        db,
        report=report,
        gps_accuracy_meters=payload.location_accuracy_meters,
    )

    if payload.local_queue_id or payload.is_delayed_offline_submission:
        captured_ref = payload.client_captured_at or now_utc
        if captured_ref.tzinfo is None:
            captured_ref = captured_ref.replace(tzinfo=timezone.utc)
        delay_sec = max(0.0, (now_utc - captured_ref).total_seconds())
        db.add(
            OfflineSubmissionMetadata(
                report_id=report.id,
                local_queue_id=payload.local_queue_id or f"q-{rep_ref}",
                client_captured_at=captured_ref,
                synced_at=now_utc,
                delay_seconds=round(delay_sec, 1),
                is_delayed_evidence=payload.is_delayed_offline_submission,
                user_reconfirmed=payload.user_reconfirmed,
                compression_stats_json={
                    "sync_state": "SYNCED",
                    "original_kb": payload.original_kb,
                    "compressed_kb": payload.compressed_kb,
                },
            )
        )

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

    clustered_incident = (
        crowd_corroboration_service.attach_proximal_report_or_cluster(db, new_report=report)
        if payload.cluster_proximal
        else None
    )
    if clustered_incident is not None:
        incident = clustered_incident
        inc_ref = incident.reference_code
        db.add(IncidentReport(incident_id=incident.id, report_id=report.id, linked_by_user_id=current_user.id))
    else:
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

    created_asset: MediaAsset | None = None
    safe_uri: str | None = None
    if payload.inline_photo_data_uri:
        safe_uri = _validate_inline_photo_data_uri(payload.inline_photo_data_uri)
        is_sim = safe_uri.startswith("data:image/svg+xml")
        dhash_int = compute_dhash(inline_data_uri=safe_uri)
        dhash_str = f"{dhash_int:016x}" if dhash_int is not None else None
        asset = MediaAsset(
            report_id=report.id,
            uploaded_by_user_id=current_user.id,
            media_type="photo",
            mime_type="image/svg+xml" if is_sim else "image/jpeg",
            byte_size=len(safe_uri),
            storage_backend="inline",
            inline_data_uri=safe_uri,
            evidence_sha256=compute_evidence_sha256(safe_uri.encode("utf-8")),
            dhash_hex=dhash_str,
            capture_source=payload.capture_source if payload.capture_source != "no_media" else ("simulated" if is_sim else "gallery_import"),
            client_captured_at=payload.client_captured_at,
            server_received_at=now_utc,
            caption=payload.photo_caption or f"Citizen capture — {payload.address_label}",
            is_simulated_asset=is_sim,
        )
        db.add(asset)
        db.flush()
        created_asset = asset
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

    evidence_authenticity_service.evaluate(
        db,
        report=report,
        asset=created_asset,
        inline_data_uri=safe_uri,
    )
    crowd_corroboration_service.evaluate_for_incident(db, incident=incident)

    if clustered_incident is None:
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

    background_tasks.add_task(run_intelligence_pipeline_background, report.id)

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
        "items": _serialize_reports_batch(db, list(rows), include_private=True),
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
        "items": _serialize_reports_batch(db, list(rows), include_private=True),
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
    request: Request,
    file: UploadFile = File(...),
    caption: str = Form(default="Citizen uploaded photo"),
    capture_source: str = Form(default="live_camera"),
    client_captured_at: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, limit_override=20)
    report = db.get(CitizenReport, report_id)
    if not report or report.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Report not found.")
    is_authority = current_user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    if not is_authority and report.reporter_user_id != current_user.id:
        record_security_event(
            db,
            action="AUTHZ_DENIED",
            resource=f"/api/v1/reports/{report_id}/media",
            result="DENIED",
            risk_category="BOLA_UPLOAD",
            summary="Cross-user report media upload attempt blocked.",
            actor=current_user,
        )
        raise HTTPException(status_code=403, detail="Not authorized to attach media to this report.")

    settings = get_settings()
    raw_bytes = await file.read(settings.MAX_UPLOAD_BYTES + 1)
    try:
        mime_type = validate_media_bytes(raw_bytes, file.content_type or "")
    except HTTPException as exc:
        if exc.status_code == 400 and ("malware" in str(exc.detail).lower() or "script" in str(exc.detail).lower()):
            record_security_event(
                db,
                action="UPLOAD_MALWARE_OR_POLYGLOT_REJECTED",
                resource=f"/api/v1/reports/{report_id}/media",
                result="REJECTED",
                risk_category="MALICIOUS_UPLOAD",
                summary=str(exc.detail),
                actor=current_user,
            )
        raise
    allowed_sources = {"live_camera", "gallery_import", "messaging_attachment", "no_media", "simulated"}
    safe_capture_source = capture_source if capture_source in allowed_sources else "gallery_import"
    parsed_client_ts: datetime | None = None
    if client_captured_at:
        try:
            parsed_client_ts = datetime.fromisoformat(client_captured_at.replace("Z", "+00:00"))
        except Exception:
            parsed_client_ts = None

    pre_strip_exif = await asyncio.to_thread(extract_safe_exif_summary, raw_bytes)
    sanitized_bytes = await asyncio.to_thread(strip_image_exif, raw_bytes, mime_type)
    evidence_digest = compute_evidence_sha256(sanitized_bytes)
    dhash_int = await asyncio.to_thread(compute_dhash, raw_bytes=sanitized_bytes)
    dhash_str = f"{dhash_int:016x}" if dhash_int is not None else None
    storage = get_storage_backend()
    key, size = await asyncio.to_thread(storage.save, sanitized_bytes, mime_type, "reports")
    blurred_bytes = await asyncio.to_thread(create_privacy_blurred_copy, sanitized_bytes, mime_type)
    anon_key: str | None = None
    if blurred_bytes:
        anon_key, _ = await asyncio.to_thread(storage.save, blurred_bytes, "image/jpeg", "reports_redacted")

    now_utc = datetime.now(timezone.utc)
    try:
        asset = MediaAsset(
            report_id=report.id,
            uploaded_by_user_id=current_user.id,
            media_type="video" if mime_type.startswith("video/") else "photo",
            mime_type=mime_type,
            byte_size=size,
            storage_backend="local",
            storage_key=key,
            anonymized_storage_key=anon_key,
            exif_stripped=mime_type.startswith("image/"),
            evidence_sha256=evidence_digest,
            dhash_hex=dhash_str,
            capture_source=safe_capture_source,
            client_captured_at=parsed_client_ts,
            server_received_at=now_utc,
            exif_summary_json=pre_strip_exif,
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
        auth_rec = evidence_authenticity_service.evaluate(
            db,
            report=report,
            asset=asset,
            raw_bytes=sanitized_bytes,
        )
        db.commit()
    except Exception:
        db.rollback()
        if hasattr(storage, "delete"):
            storage.delete(key)
        raise

    return {
        "id": str(asset.id),
        "mime_type": asset.mime_type,
        "byte_size": asset.byte_size,
        "url": f"/api/v1/media/{asset.id}",
        "caption": asset.caption,
        "capture_source": asset.capture_source,
        "evidence_sha256": asset.evidence_sha256,
        "dhash_hex": asset.dhash_hex,
        "authenticity_status": auth_rec.status,
    }
