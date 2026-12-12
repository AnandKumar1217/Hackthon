import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_roles
from app.intelligence.assistant import answer_operational_query
from app.intelligence.decision_support import generate_operator_recommendations
from app.intelligence.models.governance import compute_model_governance_summary
from app.intelligence.models.registry import (
    ensure_model_registry_seeded,
    get_registry_and_monitoring,
)
from app.intelligence.multilingual import analyze_multilingual_text
from app.intelligence.pipeline import (
    run_intelligence_pipeline_background,
    run_intelligence_pipeline_sync,
)
from app.intelligence.risk.explanations import build_priority_explanation
from app.intelligence.risk.exposure import analyze_exposure
from app.intelligence.temporal import analyze_incident_temporal_context
from app.models import (
    AIAssessment,
    AIPipelineRun,
    AuditLog,
    CitizenReport,
    DuplicateSuggestion,
    Incident,
    IncidentEvidence,
    IncidentReport,
    ResponseEvent,
    RiskAssessment,
    User,
    UserRole,
)

router = APIRouter(prefix="/intelligence", tags=["AI Intelligence Engine"])


def _serialize_ai_assessment(a: AIAssessment) -> dict:
    return {
        "id": str(a.id),
        "incident_id": str(a.incident_id),
        "version_number": a.version_number,
        "vision_model_version": a.vision_model_version,
        "detected_category": a.detected_category,
        "detected_depth_cm_estimate": a.detected_depth_cm_estimate,
        "depth_uncertainty_cm": a.depth_uncertainty_cm,
        "depth_estimation_status": (
            "DEPTH_NOT_ESTIMABLE" if a.detected_depth_cm_estimate is None else "ESTIMATED"
        ),
        "depth_estimation_reason": (
            "Physical flood depth (cm) cannot be measured reliably from uncalibrated 2D citizen photographs without field gauge calibration."
        ),
        "severity_recommendation": a.severity_recommendation,
        "confidence_score": a.confidence_score,
        "water_coverage_pct": a.water_coverage_pct,
        "exposure_range_min": a.exposure_range_min,
        "exposure_range_max": a.exposure_range_max,
        "critical_assets_nearby": a.critical_assets_nearby,
        "duplicate_cluster_id": a.duplicate_cluster_id,
        "duplicate_similarity_score": a.duplicate_similarity_score,
        "explanation_summary": a.explanation_summary,
        "is_advisory_only": True,
        "processing_status": a.processing_status,
        "inference_latency_ms": a.inference_latency_ms,
        "quality": a.quality_json,
        "objects_detected": a.objects_detected_json,
        "segmentation": a.segmentation_json,
        "limitations": a.limitations_json,
        "evidence_provenance": a.evidence_provenance_json,
        "evaluated_at": a.evaluated_at.isoformat(),
    }


@router.post("/reports/{report_id}/analyze")
def analyze_report(
    report_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    async_mode: bool = Query(default=False),
    current_user: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN, UserRole.CITIZEN)),
    db: Session = Depends(get_db),
):
    report = db.get(CitizenReport, report_id)
    if not report or report.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Report not found.")
    if current_user.role == UserRole.CITIZEN and report.reporter_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to analyze another citizen's report.")

    if async_mode:
        background_tasks.add_task(run_intelligence_pipeline_background, report.id)
        return {"report_id": str(report.id), "status": "queued"}

    run = run_intelligence_pipeline_sync(db, report_id=report.id)
    return {
        "run_id": str(run.id),
        "report_id": str(run.report_id),
        "incident_id": str(run.incident_id) if run.incident_id else None,
        "overall_status": run.overall_status,
        "current_stage": run.current_stage,
        "total_latency_ms": run.total_latency_ms,
        "stages": run.stages_json,
        "error_message": run.error_message,
    }


@router.get("/reports/{report_id}")
def get_report_intelligence_status(
    report_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Privacy-safe citizen/authority report intelligence status.
    For CITIZEN users, strictly omits internal risk scores, private evidence, and operator notes.
    """
    report = db.get(CitizenReport, report_id)
    if not report or report.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Report not found.")
    is_authority = current_user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    if not is_authority and report.reporter_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to view this report's processing status.")

    latest_run = db.scalar(
        select(AIPipelineRun)
        .where(AIPipelineRun.report_id == report.id)
        .order_by(AIPipelineRun.started_at.desc())
    )
    link = db.scalar(select(IncidentReport).where(IncidentReport.report_id == report.id))
    incident = db.get(Incident, link.incident_id) if link else None
    latest_ai = (
        db.scalar(
            select(AIAssessment)
            .where(AIAssessment.incident_id == incident.id)
            .order_by(AIAssessment.version_number.desc())
        )
        if incident
        else None
    )

    quality = latest_ai.quality_json if latest_ai else {}
    needs_clearer_photo = bool(
        quality.get("is_blurry") or quality.get("is_low_light") or quality.get("is_corrupted")
    )

    matched_links = (
        db.scalars(select(IncidentReport).where(IncidentReport.incident_id == incident.id)).all()
        if incident
        else []
    )

    public_safe = {
        "report_id": str(report.id),
        "reference_code": report.reference_code,
        "processing_status": latest_run.overall_status if latest_run else "pending",
        "current_stage": latest_run.current_stage if latest_run else "queued",
        "additional_evidence_requested": needs_clearer_photo,
        "evidence_quality_guidance": (
            "Uploaded photo appears blurry, dark, or unreadable. If safe to do so, you may attach a clearer photo without approaching floodwater."
            if needs_clearer_photo
            else "Submitted photo passed basic visual quality checks."
        ),
        "matched_to_existing_incident": len(matched_links) > 1,
        "linked_incident_reference": incident.reference_code if incident else None,
        "public_incident_status": incident.status if incident else report.report_status,
        "advisory_notice": (
            "AI processing is advisory only and does NOT certify road safety or verified water depth."
        ),
    }

    if is_authority:
        public_safe["stages"] = latest_run.stages_json if latest_run else []
        public_safe["total_latency_ms"] = latest_run.total_latency_ms if latest_run else 0.0

    return public_safe


@router.get("/incidents/{incident_id}/assessment")
def get_incident_ai_assessment(
    incident_id: uuid.UUID,
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")
    versions = db.scalars(
        select(AIAssessment)
        .where(AIAssessment.incident_id == inc.id)
        .order_by(AIAssessment.version_number.desc())
    ).all()
    return {
        "incident_id": str(inc.id),
        "reference_code": inc.reference_code,
        "latest": _serialize_ai_assessment(versions[0]) if versions else None,
        "history": [_serialize_ai_assessment(v) for v in versions],
    }


@router.get("/duplicates")
def list_all_pending_duplicates(
    limit: int = Query(default=40, ge=1, le=100),
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Single-query overview of active duplicate candidates across open incidents (eliminates N+1 UI polling)."""
    rows = db.scalars(
        select(DuplicateSuggestion)
        .where(DuplicateSuggestion.operator_decision == "pending")
        .order_by(DuplicateSuggestion.similarity_score.desc())
        .limit(limit)
    ).all()
    if not rows:
        return {"suggestions": []}
    inc_ids = {s.source_incident_id for s in rows} | {s.candidate_incident_id for s in rows}
    incs = {
        i.id: i
        for i in db.scalars(
            select(Incident).where(Incident.id.in_(inc_ids), Incident.deleted_at.is_(None))
        ).all()
    }
    out = []
    for s in rows:
        src = incs.get(s.source_incident_id)
        cand = incs.get(s.candidate_incident_id)
        if not src or not cand or src.status == "CLOSED" or cand.status == "CLOSED":
            continue
        out.append(
            {
                "id": str(s.id),
                "source_incident_id": str(src.id),
                "source_reference_code": src.reference_code,
                "source_title": src.title,
                "candidate_incident_id": str(cand.id),
                "candidate_reference_code": cand.reference_code,
                "candidate_title": cand.title,
                "candidate_status": cand.status,
                "match_classification": s.match_classification,
                "similarity_score": s.similarity_score,
                "distance_meters": s.distance_meters,
                "time_diff_minutes": s.time_diff_minutes,
                "image_similarity": s.image_similarity,
                "text_similarity": s.text_similarity,
                "category_match": s.category_match,
                "reasons": s.reasons_json,
                "operator_decision": s.operator_decision,
            }
        )
    return {"suggestions": out}


@router.get("/incidents/{incident_id}/duplicates")
def get_incident_duplicates(
    incident_id: uuid.UUID,
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")
    rows = db.scalars(
        select(DuplicateSuggestion)
        .where(
            (DuplicateSuggestion.source_incident_id == inc.id)
            | (DuplicateSuggestion.candidate_incident_id == inc.id)
        )
        .order_by(DuplicateSuggestion.similarity_score.desc())
    ).all()

    out = []
    for s in rows:
        other_id = s.candidate_incident_id if s.source_incident_id == inc.id else s.source_incident_id
        other = db.get(Incident, other_id)
        if not other or other.status == "CLOSED":
            continue
        out.append(
            {
                "id": str(s.id),
                "source_incident_id": str(s.source_incident_id),
                "candidate_incident_id": str(other.id),
                "candidate_reference_code": other.reference_code,
                "candidate_title": other.title,
                "candidate_status": other.status,
                "match_classification": s.match_classification,
                "similarity_score": s.similarity_score,
                "distance_meters": s.distance_meters,
                "time_diff_minutes": s.time_diff_minutes,
                "image_similarity": s.image_similarity,
                "text_similarity": s.text_similarity,
                "category_match": s.category_match,
                "reasons": s.reasons_json,
                "operator_decision": s.operator_decision,
            }
        )
    return {"incident_id": str(inc.id), "suggestions": out}


@router.post("/incidents/{incident_id}/duplicates/{suggestion_id}/dismiss")
def dismiss_duplicate_suggestion(
    incident_id: uuid.UUID,
    suggestion_id: uuid.UUID,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    sug = db.get(DuplicateSuggestion, suggestion_id)
    if not sug or (sug.source_incident_id != incident_id and sug.candidate_incident_id != incident_id):
        raise HTTPException(status_code=404, detail="Duplicate suggestion not found.")
    sug.operator_decision = "dismissed"
    sug.reviewed_by_name = operator.full_name
    db.add(
        AuditLog(
            actor_user_id=operator.id,
            actor_name=operator.full_name,
            actor_role=operator.role.value,
            action="DUPLICATE_SUGGESTION_DISMISSED",
            target_id=str(suggestion_id),
            details=f"Operator dismissed suggested duplicate match for incident {incident_id}.",
        )
    )
    db.commit()
    return {"id": str(sug.id), "operator_decision": sug.operator_decision}


@router.get("/incidents/{incident_id}/exposure")
def get_incident_exposure(
    incident_id: uuid.UUID,
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return analyze_exposure(db, inc)


@router.get("/incidents/{incident_id}/priority")
def get_incident_priority_history(
    incident_id: uuid.UUID,
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")
    versions = db.scalars(
        select(RiskAssessment)
        .where(RiskAssessment.incident_id == inc.id)
        .order_by(RiskAssessment.version_number.desc())
    ).all()

    history = [
        {
            "id": str(r.id),
            "version_number": r.version_number,
            "fpi_score": r.fpi_score,
            "rank_band": r.rank_band,
            "components": {
                "life_safety_severity": r.life_safety_severity_score,
                "potential_exposure": r.potential_exposure_score,
                "flood_intensity": r.flood_intensity_score,
                "critical_infra_impact": r.critical_infra_impact_score,
                "evidence_confidence": r.evidence_confidence_score,
            },
            "emergency_override_applied": r.emergency_override_applied,
            "emergency_override_reason": r.emergency_override_reason,
            "weights_used": r.weights_used,
            "weights_disclaimer": r.weights_disclaimer,
            "explanation_breakdown": build_priority_explanation(
                fpi_score=r.fpi_score,
                rank_band=r.rank_band,
                factors=r.factors,
                emergency_override=r.emergency_override_applied,
                ruleset_version="FPI-Ruleset-v3.0-demo",
            ),
            "computed_at": r.computed_at.isoformat(),
        }
        for r in versions
    ]
    return {
        "incident_id": str(inc.id),
        "latest": history[0] if history else None,
        "history": history,
    }


@router.get("/models")
def list_registered_models(
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return get_registry_and_monitoring(db)


@router.get("/health")
def intelligence_health(db: Session = Depends(get_db)):
    data = get_registry_and_monitoring(db)
    return {
        "status": "ok",
        "mode": "demo_heuristic_and_deterministic_rules",
        "registered_models_count": len(data["models"]),
        "monitoring": data["monitoring"],
    }


@router.get("/governance")
def get_model_governance(
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return compute_model_governance_summary(db)


@router.get("/incidents/{incident_id}/history")
def get_incident_full_intelligence_history(
    incident_id: uuid.UUID,
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Non-destructive full provenance ledger: citizen reports (verbatim + gloss), AI versions, priority history, and human actions."""
    inc = db.get(Incident, incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")

    links = db.scalars(select(IncidentReport).where(IncidentReport.incident_id == inc.id)).all()
    report_ids = [l.report_id for l in links]
    reports = (
        db.scalars(
            select(CitizenReport).where(CitizenReport.id.in_(report_ids)).order_by(CitizenReport.reported_at.asc())
        ).all()
        if report_ids
        else []
    )
    evidence_items = db.scalars(
        select(IncidentEvidence).where(IncidentEvidence.incident_id == inc.id).order_by(IncidentEvidence.created_at.asc())
    ).all()
    ai_versions = db.scalars(
        select(AIAssessment).where(AIAssessment.incident_id == inc.id).order_by(AIAssessment.version_number.desc())
    ).all()
    risk_versions = db.scalars(
        select(RiskAssessment).where(RiskAssessment.incident_id == inc.id).order_by(RiskAssessment.version_number.desc())
    ).all()
    events = db.scalars(
        select(ResponseEvent).where(ResponseEvent.incident_id == inc.id).order_by(ResponseEvent.created_at.desc())
    ).all()

    return {
        "incident_id": str(inc.id),
        "reference_code": inc.reference_code,
        "verification_status": inc.status,
        "confidence_latest": ai_versions[0].confidence_score if ai_versions else None,
        "original_citizen_reports": [
            {
                "report_id": str(r.id),
                "reference_code": r.reference_code,
                "category": r.category,
                "original_title": r.title,
                "original_description": r.description,
                "original_voice_transcript": r.voice_transcript,
                "language": getattr(r, "language", None),
                "multilingual_advisory": analyze_multilingual_text(
                    f"{r.title} {r.description} {r.voice_transcript or ''}",
                    declared_language=getattr(r, "language", None),
                ),
                "submitted_at": r.reported_at.isoformat(),
            }
            for r in reports
        ],
        "evidence_references": [
            {
                "id": str(e.id),
                "media_asset_id": str(e.media_asset_id) if e.media_asset_id else None,
                "evidence_type": e.evidence_type,
                "caption": e.caption,
                "added_by_role": e.added_by_role,
                "created_at": e.created_at.isoformat(),
            }
            for e in evidence_items
        ],
        "ai_assessment_history": [_serialize_ai_assessment(v) for v in ai_versions],
        "priority_history": [
            {
                "version_number": r.version_number,
                "fpi_score": r.fpi_score,
                "rank_band": r.rank_band,
                "emergency_override_applied": r.emergency_override_applied,
                "explanation": r.explanation,
                "computed_at": r.computed_at.isoformat(),
            }
            for r in risk_versions
        ],
        "human_review_history": [
            {
                "id": str(ev.id),
                "actor_name": ev.actor_name,
                "actor_role": ev.actor_role,
                "event_type": ev.event_type,
                "title": ev.title,
                "description": ev.description,
                "timestamp": ev.created_at.isoformat(),
            }
            for ev in events
        ],
    }


class MultilingualAnalyzeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    declared_language: str | None = Field(default=None, pattern="^(en|kn|te|hi)$")


@router.post("/multilingual/analyze")
def analyze_multilingual_report_text(
    payload: MultilingualAnalyzeRequest,
    _user: User = Depends(get_current_user),
):
    return analyze_multilingual_text(payload.text, declared_language=payload.declared_language)


@router.get("/incidents/{incident_id}/temporal")
def get_incident_temporal_intelligence(
    incident_id: uuid.UUID,
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc or inc.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return analyze_incident_temporal_context(db, inc)


@router.get("/incidents/{incident_id}/recommendations")
def get_incident_decision_support(
    incident_id: uuid.UUID,
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc or inc.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return generate_operator_recommendations(db, inc)


class AssistantQueryRequest(BaseModel):
    question: str = Field(min_length=2, max_length=600)
    incident_id: uuid.UUID | None = None


@router.post("/assistant/query")
def query_flood_intelligence_assistant(
    payload: AssistantQueryRequest,
    user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return answer_operational_query(
        db,
        question=payload.question,
        user=user,
        incident_id=payload.incident_id,
    )
