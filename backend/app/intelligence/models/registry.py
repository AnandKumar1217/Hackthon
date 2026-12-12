from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.intelligence.models.metadata import (
    INITIAL_REGISTERED_MODELS,
    PUBLIC_DATASET_EVALUATION_NOTES,
)
from app.models import AIAssessment, AIModelRegistry, AIPipelineRun


def ensure_model_registry_seeded(db: Session) -> list[AIModelRegistry]:
    existing = db.scalars(select(AIModelRegistry)).all()
    if not existing:
        now = datetime.now(timezone.utc)
        for spec in INITIAL_REGISTERED_MODELS:
            db.add(
                AIModelRegistry(
                    model_name=spec["model_name"],
                    model_version=spec["model_version"],
                    task=spec["task"],
                    model_source=spec["model_source"],
                    licence=spec["licence"],
                    artifact_location=spec["artifact_location"],
                    input_requirements=spec["input_requirements"],
                    output_schema=spec["output_schema"],
                    evaluation_metrics=spec["evaluation_metrics"],
                    deployment_status=spec["deployment_status"],
                    last_updated=now,
                )
            )
        db.commit()
        existing = db.scalars(select(AIModelRegistry)).all()
    return list(existing)


def get_registry_and_monitoring(db: Session) -> dict[str, Any]:
    models = ensure_model_registry_seeded(db)

    total_runs = db.scalar(select(func.count()).select_from(AIPipelineRun)) or 0
    failed_runs = (
        db.scalar(
            select(func.count())
            .select_from(AIPipelineRun)
            .where(AIPipelineRun.overall_status == "failed")
        )
        or 0
    )
    queued_runs = (
        db.scalar(
            select(func.count())
            .select_from(AIPipelineRun)
            .where(AIPipelineRun.overall_status.in_(["queued", "running"]))
        )
        or 0
    )
    avg_latency_raw = db.scalar(
        select(func.avg(AIPipelineRun.total_latency_ms)).where(
            AIPipelineRun.overall_status == "completed",
            AIPipelineRun.total_latency_ms > 0,
        )
    )
    avg_latency_ms = round(float(avg_latency_raw), 2) if avg_latency_raw else 0.0

    total_assessments = db.scalar(select(func.count()).select_from(AIAssessment)) or 0
    high_conf = (
        db.scalar(select(func.count()).select_from(AIAssessment).where(AIAssessment.confidence_score >= 0.75))
        or 0
    )
    mod_conf = (
        db.scalar(
            select(func.count())
            .select_from(AIAssessment)
            .where(AIAssessment.confidence_score >= 0.45, AIAssessment.confidence_score < 0.75)
        )
        or 0
    )
    low_conf = max(0, int(total_assessments) - int(high_conf) - int(mod_conf))
    conf_dist = {
        "high_ge_0.75": int(high_conf),
        "moderate_0.45_to_0.75": int(mod_conf),
        "low_lt_0.45": int(low_conf),
    }

    return {
        "models": [
            {
                "id": str(m.id),
                "model_name": m.model_name,
                "model_version": m.model_version,
                "task": m.task,
                "model_source": m.model_source,
                "licence": m.licence,
                "artifact_location": m.artifact_location,
                "input_requirements": m.input_requirements,
                "output_schema": m.output_schema,
                "evaluation_metrics": m.evaluation_metrics,
                "deployment_status": m.deployment_status,
                "last_updated": m.last_updated.isoformat(),
            }
            for m in models
        ],
        "monitoring": {
            "total_pipeline_runs": total_runs,
            "failed_jobs": failed_runs,
            "processing_queue_length": queued_runs,
            "avg_inference_latency_ms": avg_latency_ms,
            "confidence_distribution": conf_dist,
            "total_assessments_recorded": int(total_assessments),
        },
        "dataset_evaluation_catalog": PUBLIC_DATASET_EVALUATION_NOTES,
    }
