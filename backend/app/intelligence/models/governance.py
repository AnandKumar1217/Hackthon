"""
Phase 11 Model Governance, Human Override Audit & Drift Monitoring Telemetry.
Provides strict model provenance, operator override accountability, confidence drift tracking,
and explicit human-approval rollback policy (never auto-retrains on production citizen data).
"""
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.intelligence.models.metadata import PUBLIC_DATASET_EVALUATION_NOTES
from app.intelligence.models.registry import ensure_model_registry_seeded
from app.models import AIAssessment, AIPipelineRun, AuditLog, RiskAssessment

HUMAN_OVERRIDE_ACTIONS = {
    "INCIDENT_VERIFIED",
    "INCIDENT_REJECTED",
    "INCIDENT_CLOSED",
    "INCIDENT_REOPENED",
    "INCIDENT_MERGED",
    "INCIDENT_SPLIT",
    "DUPLICATE_DISMISSED",
    "SEVERITY_OVERRIDE",
}


def compute_model_governance_summary(db: Session) -> dict[str, Any]:
    models = ensure_model_registry_seeded(db)
    runs = db.scalars(select(AIPipelineRun).order_by(desc(AIPipelineRun.started_at)).limit(100)).all()
    assessments = db.scalars(select(AIAssessment).order_by(desc(AIAssessment.evaluated_at)).limit(100)).all()
    risk_rows = db.scalars(select(RiskAssessment).order_by(desc(RiskAssessment.computed_at)).limit(100)).all()
    override_logs = db.scalars(
        select(AuditLog)
        .where(AuditLog.action.in_(HUMAN_OVERRIDE_ACTIONS))
        .order_by(desc(AuditLog.created_at))
        .limit(30)
    ).all()

    # Quality & confidence drift summary (recent 20 vs baseline earlier runs)
    conf_scores = [float(a.confidence_score) for a in assessments]
    blur_flags = sum(1 for a in assessments if bool((a.quality_json or {}).get("is_blurry")))
    low_light_flags = sum(1 for a in assessments if bool((a.quality_json or {}).get("is_low_light")))

    recent_confs = conf_scores[:15]
    older_confs = conf_scores[15:]
    mean_recent = round(sum(recent_confs) / len(recent_confs), 3) if recent_confs else 0.0
    mean_older = round(sum(older_confs) / len(older_confs), 3) if older_confs else mean_recent
    conf_shift = round(mean_recent - mean_older, 3)

    emergency_override_count = sum(1 for r in risk_rows if r.emergency_override_applied)
    failed_runs = sum(1 for r in runs if r.overall_status == "failed")

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "governance_policy": {
            "auto_retrain_enabled": False,
            "human_review_mandatory": True,
            "citizen_upload_training_permitted": False,
            "rollback_protocol": (
                "Each AIAssessment and RiskAssessment row records explicit model_name@version and ruleset_version. "
                "Rollback reverts INTELLIGENCE_RULESET_VERSION / ONNX manifest pointer without modifying historical predictions."
            ),
        },
        "registered_models_count": len(models),
        "models": [
            {
                "model_name": m.model_name,
                "model_version": m.model_version,
                "task": m.task,
                "licence": m.licence,
                "deployment_status": m.deployment_status,
                "artifact_location": m.artifact_location,
                "rollback_target": "baseline-opencv-heuristic-0.4.0-demo",
                "evaluation_metrics": m.evaluation_metrics,
                "last_updated": m.last_updated.isoformat(),
            }
            for m in models
        ],
        "dataset_provenance": PUBLIC_DATASET_EVALUATION_NOTES,
        "drift_and_calibration_monitor": {
            "sample_assessments": len(assessments),
            "sample_pipeline_runs": len(runs),
            "failed_pipeline_runs": failed_runs,
            "mean_confidence_recent": mean_recent,
            "mean_confidence_prior": mean_older,
            "confidence_shift_delta": conf_shift,
            "drift_status": "ATTENTION_SHIFT" if abs(conf_shift) >= 0.15 else "STABLE_BASELINE",
            "blur_rejection_or_warning_pct": round((blur_flags / len(assessments)) * 100.0, 1) if assessments else 0.0,
            "low_light_rate_pct": round((low_light_flags / len(assessments)) * 100.0, 1) if assessments else 0.0,
            "emergency_safety_overrides_recorded": emergency_override_count,
            "calibration_note": (
                "Field ECE calibration requires >=200 adjudicated Bengaluru monsoon images. "
                "See controlled multi-condition diagnostic suite (`n=24`) in evaluate_synthetic.py."
            ),
        },
        "human_override_logs": [
            {
                "id": str(log.id),
                "action": log.action,
                "actor_name": log.actor_name,
                "actor_role": log.actor_role,
                "target_id": log.target_id,
                "details": log.details,
                "created_at": log.created_at.isoformat(),
            }
            for log in override_logs
        ],
    }
