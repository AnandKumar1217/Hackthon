"""
Post-Release Improvement Sprint API Endpoints (`/api/v1/sprint/*`):
- Road-safety & safe-route corridor advisory (with explicit epistemic uncertainty).
- Rainfall context freshness & historical hotspot non-live separation.
- Authority Incident Evidence Intelligence & auditable review actions.
- Location snapping / ambiguity resolution endpoint.
- Official WhatsApp Cloud & Telegram Bot API webhook receivers (signature & consent gated).
- Scientific CV validation framework metadata (PENDING_REAL_DATA_VALIDATION).
"""
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_roles
from app.core.rate_limit import enforce_rate_limit
from app.models import (
    AuditLog,
    CitizenReport,
    CrowdCorroborationRecord,
    EvidenceAuthenticityAssessment,
    Incident,
    IncidentReport,
    LocationResolutionRecord,
    MediaAsset,
    OfflineSubmissionMetadata,
    ResponseEvent,
    User,
    UserRole,
    VisualSeverityAssessment,
)
from app.schemas import EvidenceReviewRequest, LocationResolveRequest
from app.sprint.crowd_corroboration import crowd_corroboration_service
from app.sprint.evidence_authenticity import evidence_authenticity_service
from app.sprint.messaging_channels import telegram_adapter, whatsapp_adapter
from app.sprint.route_and_rainfall import (
    SCIENTIFIC_DATASET_VALIDATION_FRAMEWORK,
    rainfall_risk_service,
    road_resolution_service,
    safe_route_service,
)
from app.sprint.visual_severity import visual_severity_service

router = APIRouter(prefix="/sprint", tags=["Post-Release Sprint Intelligence"])


@router.get("/road-safety/advisory")
def get_road_safety_advisory(
    lat: float = Query(default=12.9352, ge=-90.0, le=90.0),
    lng: float = Query(default=77.6245, ge=-180.0, le=180.0),
    db: Session = Depends(get_db),
):
    """
    Citizen-facing Bengaluru corridor advisory.
    Never certifies unverified corridors as 'safe' purely from missing reports.
    """
    res = safe_route_service.evaluate_corridors(db, lat=lat, lng=lng)
    db.commit()
    return res


@router.get("/rainfall-context")
def get_rainfall_context(db: Session = Depends(get_db)):
    res = rainfall_risk_service.get_current_context(db)
    db.commit()
    return res


@router.get("/validation-framework")
def get_ai_validation_framework():
    return SCIENTIFIC_DATASET_VALIDATION_FRAMEWORK


@router.post("/location/resolve")
def resolve_location_candidates(
    payload: LocationResolveRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.report_id:
        report = db.get(CitizenReport, payload.report_id)
        if not report or report.deleted_at is not None:
            raise HTTPException(status_code=404, detail="Citizen report not found.")
        if current_user.role == UserRole.CITIZEN and report.reporter_user_id != current_user.id:
            raise HTTPException(status_code=403, detail="Cannot modify another citizen's report location.")
        report.latitude = payload.latitude
        report.longitude = payload.longitude
        if payload.gps_accuracy_meters is not None:
            report.location_accuracy_meters = payload.gps_accuracy_meters
        rec = road_resolution_service.resolve_and_record(
            db,
            report=report,
            gps_accuracy_meters=payload.gps_accuracy_meters,
        )
        if payload.confirmed_road_name:
            report.snapped_road_name = payload.confirmed_road_name.strip()[:240]
            report.snapping_status = "USER_CONFIRMED_ROAD"
            report.snapping_confidence = 0.95
            rec.selected_road_name = report.snapped_road_name
            rec.resolution_status = "USER_CONFIRMED_ROAD"
            rec.confidence = 0.95
        db.commit()
        return {
            "report_id": str(report.id),
            "raw_latitude": rec.raw_latitude,
            "raw_longitude": rec.raw_longitude,
            "gps_accuracy_meters": rec.gps_accuracy_meters,
            "resolution_status": rec.resolution_status,
            "selected_road_name": rec.selected_road_name,
            "snapped_latitude": rec.snapped_latitude,
            "snapped_longitude": rec.snapped_longitude,
            "confidence": rec.confidence,
            "ambiguity_flags": rec.ambiguity_flags_json,
            "candidates": rec.candidates_json,
        }

    # Pre-submit non-mutating preview evaluation using an ephemeral CitizenReport carrier
    dummy = CitizenReport(
        reference_code="PREVIEW",
        category="road_flooding",
        title="Preview",
        description="Preview coordinates",
        address_label="Bengaluru",
        latitude=payload.latitude,
        longitude=payload.longitude,
        location_accuracy_meters=payload.gps_accuracy_meters,
    )
    from app.sprint.route_and_rainfall import BENGALURU_CORRIDORS
    from app.services.incident_service import haversine_meters

    ranked = sorted(
        [
            {
                "road_name": c["name"],
                "ward": c["ward"],
                "distance_meters": round(haversine_meters(dummy.latitude, dummy.longitude, c["lat"], c["lng"]), 1),
                "lat": c["lat"],
                "lng": c["lng"],
                "is_flyover_corridor": c["is_flyover_corridor"],
            }
            for c in BENGALURU_CORRIDORS
        ],
        key=lambda x: x["distance_meters"],
    )
    top = ranked[0]
    second = ranked[1] if len(ranked) > 1 else None
    flags: list[str] = []
    if payload.gps_accuracy_meters is not None and payload.gps_accuracy_meters > 75.0:
        flags.append(f"POOR_GPS_ACCURACY_{int(payload.gps_accuracy_meters)}M")
    if top["is_flyover_corridor"]:
        flags.append("FLYOVER_OR_UNDERPASS_AMBIGUITY")
    if second and abs(second["distance_meters"] - top["distance_meters"]) < 60.0:
        flags.append("PARALLEL_CORRIDOR_AMBIGUITY")

    status_label = (
        "RETAINED_RAW_GPS_OUT_OF_RANGE"
        if top["distance_meters"] > 600.0
        else "USER_CONFIRMATION_REQUIRED"
        if flags
        else "SNAPPED_CANDIDATE_HIGH_CONF"
    )
    return {
        "raw_latitude": payload.latitude,
        "raw_longitude": payload.longitude,
        "gps_accuracy_meters": payload.gps_accuracy_meters,
        "resolution_status": status_label,
        "selected_road_name": None if top["distance_meters"] > 600.0 else top["road_name"],
        "confidence": 0.25 if top["distance_meters"] > 600.0 else (0.63 if flags else 0.88),
        "ambiguity_flags": flags,
        "candidates": ranked[:3],
    }


@router.get("/incidents/{incident_id}/evidence-intelligence")
def get_incident_evidence_intelligence(
    incident_id: uuid.UUID,
    _: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    incident = db.get(Incident, incident_id)
    if not incident or incident.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")

    links = db.scalars(select(IncidentReport).where(IncidentReport.incident_id == incident.id)).all()
    rep_ids = [l.report_id for l in links]
    reports = (
        db.scalars(select(CitizenReport).where(CitizenReport.id.in_(rep_ids))).all()
        if rep_ids
        else []
    )
    reports.sort(key=lambda r: r.reported_at, reverse=True)

    # Ensure baseline records exist lazily for historical seeded incidents
    vis_rec = db.scalar(
        select(VisualSeverityAssessment)
        .where(VisualSeverityAssessment.incident_id == incident.id)
        .order_by(desc(VisualSeverityAssessment.created_at))
    )
    if not vis_rec:
        lead_rep = reports[0] if reports else None
        lead_asset = (
            db.scalar(select(MediaAsset).where(MediaAsset.report_id == lead_rep.id))
            if lead_rep
            else None
        )
        vis_rec = visual_severity_service.evaluate(
            db,
            incident=incident,
            report=lead_rep,
            inline_data_uri=lead_asset.inline_data_uri if lead_asset else None,
        )

    corrob_rec = db.scalar(
        select(CrowdCorroborationRecord)
        .where(CrowdCorroborationRecord.incident_id == incident.id)
        .order_by(desc(CrowdCorroborationRecord.evaluated_at))
    )
    if not corrob_rec:
        corrob_rec = crowd_corroboration_service.evaluate_for_incident(db, incident=incident)

    report_evidence_items = []
    for rep in reports:
        assets = db.scalars(select(MediaAsset).where(MediaAsset.report_id == rep.id)).all()
        auth_rec = db.scalar(
            select(EvidenceAuthenticityAssessment)
            .where(EvidenceAuthenticityAssessment.report_id == rep.id)
            .order_by(desc(EvidenceAuthenticityAssessment.version_number))
        )
        if not auth_rec:
            lead_asset = assets[0] if assets else None
            auth_rec = evidence_authenticity_service.evaluate(
                db,
                report=rep,
                asset=lead_asset,
                inline_data_uri=lead_asset.inline_data_uri if lead_asset else None,
            )
        loc_rec = db.scalar(
            select(LocationResolutionRecord)
            .where(LocationResolutionRecord.report_id == rep.id)
            .order_by(desc(LocationResolutionRecord.created_at))
        )
        offline_rec = db.scalar(
            select(OfflineSubmissionMetadata).where(OfflineSubmissionMetadata.report_id == rep.id)
        )
        report_evidence_items.append(
            {
                "report_id": str(rep.id),
                "reference_code": rep.reference_code,
                "submission_source": rep.submission_source,
                "reported_at": rep.reported_at.isoformat(),
                "client_captured_at": rep.client_captured_at.isoformat() if rep.client_captured_at else None,
                "is_delayed_offline_submission": bool(rep.is_delayed_offline_submission),
                "gps_accuracy_meters": rep.location_accuracy_meters,
                "location_source": rep.location_source,
                "snapping_status": rep.snapping_status,
                "snapped_road_name": rep.snapped_road_name,
                "snapping_confidence": rep.snapping_confidence,
                "authenticity": {
                    "id": str(auth_rec.id),
                    "status": auth_rec.status,
                    "capture_source": auth_rec.capture_source,
                    "timestamp_delta_seconds": auth_rec.timestamp_delta_seconds,
                    "perceptual_similarity": auth_rec.perceptual_similarity,
                    "indicators": auth_rec.indicators_json,
                    "explanations": auth_rec.explanations_json,
                    "operator_decision": auth_rec.operator_decision,
                    "reviewed_by_name": auth_rec.reviewed_by_name,
                    "review_note": auth_rec.review_note,
                },
                "media_assets": [
                    {
                        "id": str(a.id),
                        "mime_type": a.mime_type,
                        "capture_source": a.capture_source,
                        "evidence_sha256": a.evidence_sha256,
                        "dhash_hex": a.dhash_hex,
                        "exif_stripped": a.exif_stripped,
                        "exif_summary": a.exif_summary_json,
                        "client_captured_at": a.client_captured_at.isoformat() if a.client_captured_at else None,
                        "server_received_at": a.server_received_at.isoformat() if a.server_received_at else None,
                    }
                    for a in assets
                ],
                "location_resolution": (
                    {
                        "resolution_status": loc_rec.resolution_status,
                        "selected_road_name": loc_rec.selected_road_name,
                        "confidence": loc_rec.confidence,
                        "ambiguity_flags": loc_rec.ambiguity_flags_json,
                        "candidates": loc_rec.candidates_json,
                    }
                    if loc_rec
                    else None
                ),
                "offline_metadata": (
                    {
                        "sync_state": offline_rec.compression_stats_json.get("sync_state", "SYNCED"),
                        "delay_seconds": offline_rec.delay_seconds,
                        "is_delayed_evidence": offline_rec.is_delayed_evidence,
                        "user_reconfirmed": offline_rec.user_reconfirmed,
                        "original_kb": offline_rec.compression_stats_json.get("original_kb"),
                        "compressed_kb": offline_rec.compression_stats_json.get("compressed_kb"),
                    }
                    if offline_rec
                    else None
                ),
            }
        )

    db.commit()
    return {
        "incident_id": str(incident.id),
        "reference_code": incident.reference_code,
        "visual_severity": {
            "severity_indicator": vis_rec.severity_indicator,
            "scene_classification": vis_rec.scene_classification,
            "condition_flags": vis_rec.condition_flags_json,
            "reference_objects": vis_rec.reference_objects_json,
            "occlusion_notes": vis_rec.occlusion_evidence_json,
            "image_quality_score": vis_rec.image_quality_score,
            "requires_human_review": vis_rec.human_review_recommended,
            "limitations_notice": vis_rec.uncertainty_note,
            "model_version": vis_rec.model_version,
        },
        "crowd_corroboration": {
            "corroboration_level": corrob_rec.corroboration_level,
            "linked_report_count": corrob_rec.linked_report_count,
            "unique_reporter_count": corrob_rec.unique_reporter_count,
            "unique_media_digest_count": corrob_rec.unique_media_digest_count,
            "suspicious_repeat_count": corrob_rec.suspicious_repeat_count,
            "confidence_boost": corrob_rec.confidence_boost,
            "notes": corrob_rec.notes_json,
        },
        "reports": report_evidence_items,
    }


@router.post("/evidence/{report_id}/review")
def review_report_evidence(
    report_id: uuid.UUID,
    payload: EvidenceReviewRequest,
    actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        rec = evidence_authenticity_service.record_operator_decision(
            db,
            report_id=report_id,
            decision=payload.decision,
            actor=actor,
            note=payload.note,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))

    link = db.scalar(select(IncidentReport).where(IncidentReport.report_id == report_id))
    if link:
        db.add(
            ResponseEvent(
                incident_id=link.incident_id,
                report_id=report_id,
                actor_name=actor.full_name,
                actor_role=actor.role.value.upper(),
                event_type="evidence_authenticity_reviewed",
                title=f"Evidence Decision: {payload.decision.replace('_', ' ').title()}",
                description=rec.review_note or "",
                is_public_to_citizen=(payload.decision != "marked_suspicious"),
            )
        )
        db.commit()

    return {
        "id": str(rec.id),
        "report_id": str(rec.report_id),
        "status": rec.status,
        "operator_decision": rec.operator_decision,
        "reviewed_by_name": rec.reviewed_by_name,
        "review_note": rec.review_note,
    }


@router.post("/webhooks/whatsapp")
async def whatsapp_inbound_webhook(
    request: Request,
    x_hub_signature_256: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, limit_override=60)
    raw_body = await request.body()
    if not whatsapp_adapter.verify_webhook_signature(raw_body, x_hub_signature_256):
        db.add(
            AuditLog(
                actor_name="Webhook Security Gate",
                actor_role="SYSTEM",
                action="WHATSAPP_SIGNATURE_REJECTED",
                target_id="whatsapp",
                details="Rejected inbound WhatsApp webhook payload with missing or invalid X-Hub-Signature-256.",
            )
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid X-Hub-Signature-256 webhook signature.")
    try:
        payload = await request.json()
        return whatsapp_adapter.ingest_inbound_message(db, payload=payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/webhooks/telegram")
async def telegram_inbound_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, limit_override=60)
    raw_body = await request.body()
    if not telegram_adapter.verify_webhook_signature(raw_body, x_telegram_bot_api_secret_token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid Telegram webhook secret token.")
    try:
        payload = await request.json()
        return telegram_adapter.ingest_inbound_message(db, payload=payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
