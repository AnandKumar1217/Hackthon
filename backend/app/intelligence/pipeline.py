from datetime import datetime, timezone
import time
from typing import Any
import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_session_factory
from app.core.logging import logger
from app.core.storage import get_storage_backend
from app.intelligence.config import intelligence_config
from app.intelligence.duplicates.clustering import evaluate_duplicates_for_incident
from app.intelligence.duplicates.image_similarity import compute_dhash, compute_hsv_histogram
from app.intelligence.geospatial.hotspot_analysis import compute_hotspot_proximity_score
from app.intelligence.geospatial.terrain_analysis import analyze_corridor_terrain
from app.intelligence.image.classifier import flood_classifier
from app.intelligence.image.detector import flood_detector
from app.intelligence.image.quality import assess_image_quality
from app.intelligence.image.segmentation import water_segmenter
from app.intelligence.models.registry import ensure_model_registry_seeded
from app.intelligence.multilingual import analyze_multilingual_text
from app.intelligence.risk.explanations import build_priority_explanation
from app.intelligence.risk.exposure import analyze_exposure
from app.intelligence.risk.priority import compute_phase3_priority
from app.intelligence.risk.severity import assess_flood_severity
from app.models import (
    AIAssessment,
    AIPipelineRun,
    CitizenReport,
    Incident,
    IncidentReport,
    MediaAsset,
    ResponseEvent,
    RiskAssessment,
    Ward,
)
from app.services.incident_service import CATEGORY_DEFAULT_DEPT
from app.sprint.crowd_corroboration import crowd_corroboration_service
from app.sprint.evidence_authenticity import evidence_authenticity_service
from app.sprint.visual_severity import visual_severity_service


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _record_stage(
    stages: list[dict[str, Any]],
    *,
    stage: str,
    status: str,
    started_at: str,
    model_version: str,
    error: str | None = None,
    summary: str | None = None,
) -> None:
    stages.append(
        {
            "stage": stage,
            "status": status,
            "started_at": started_at,
            "completed_at": _now_iso(),
            "model_version": model_version,
            "error": error,
            "summary": summary,
        }
    )


def run_intelligence_pipeline_sync(
    db: Session,
    *,
    report_id: uuid.UUID,
    simulate_failure_stage: str | None = None,
) -> AIPipelineRun:
    """
    Executes the full 10-stage AI Intelligence Orchestration Pipeline.
    - Non-blocking when called via FastAPI BackgroundTasks.
    - Guarantees original citizen report and incident remain intact even if a stage fails.
    - Versions every AIAssessment and RiskAssessment rather than overwriting history.
    """
    t0 = time.perf_counter()
    ensure_model_registry_seeded(db)

    report = db.get(CitizenReport, report_id)
    if not report:
        raise ValueError(f"Citizen report {report_id} not found.")

    link = db.scalar(select(IncidentReport).where(IncidentReport.report_id == report.id))
    incident = db.get(Incident, link.incident_id) if link else None

    run = AIPipelineRun(
        report_id=report.id,
        incident_id=incident.id if incident else None,
        overall_status="running",
        current_stage="report_validation",
        stages_json=[],
    )
    db.add(run)
    db.commit()
    db.refresh(run)

    stages: list[dict[str, Any]] = []

    try:
        # Stage 1: Report Validation
        st = _now_iso()
        run.current_stage = "report_validation"
        if not (-90 <= report.latitude <= 90 and -180 <= report.longitude <= 180):
            raise ValueError("Invalid coordinates on citizen report.")
        _record_stage(
            stages,
            stage="report_validation",
            status="completed",
            started_at=st,
            model_version="validation-v1.0",
            summary=f"Validated report {report.reference_code} ({report.category}).",
        )

        # Stage 1b: Non-destructive Multilingual Text Analysis
        multilingual_res = analyze_multilingual_text(
            f"{report.title} {report.description} {report.voice_transcript or ''}",
            declared_language=getattr(report, "language", None),
        )

        # Load attached media if any
        asset = db.scalar(select(MediaAsset).where(MediaAsset.report_id == report.id))
        raw_bytes: bytes | None = None
        inline_uri: str | None = asset.inline_data_uri if asset else None
        if asset and asset.storage_key and asset.storage_backend == "local":
            try:
                raw_bytes = get_storage_backend().read(asset.storage_key)
            except Exception:
                raw_bytes = None

        # Stage 2: Media Quality Assessment
        st = _now_iso()
        run.current_stage = "media_quality"
        if simulate_failure_stage == "media_quality":
            raise RuntimeError("Simulated media quality service failure")
        quality_res = assess_image_quality(raw_bytes=raw_bytes, inline_data_uri=inline_uri)
        _record_stage(
            stages,
            stage="media_quality",
            status=quality_res["processing_status"],
            started_at=st,
            model_version=quality_res["model_version"],
            summary=f"Blur={quality_res['blur_score']}, Luma={quality_res['mean_brightness']}",
        )

        # Stage 3: Image Intelligence (Classifier, Object Detector, Water Region Segmenter)
        st = _now_iso()
        run.current_stage = "image_intelligence"
        if simulate_failure_stage == "image_intelligence":
            raise RuntimeError("Simulated image intelligence inference timeout")

        cls_res = flood_classifier.classify(
            raw_bytes=raw_bytes,
            inline_data_uri=inline_uri,
            reported_category=report.category,
            quality_result=quality_res,
        )
        det_res = flood_detector.detect(
            raw_bytes=raw_bytes,
            inline_data_uri=inline_uri,
            quality_result=quality_res,
        )
        seg_res = water_segmenter.segment(
            raw_bytes=raw_bytes,
            inline_data_uri=inline_uri,
            quality_result=quality_res,
        )
        _record_stage(
            stages,
            stage="image_intelligence",
            status=cls_res["processing_status"],
            started_at=st,
            model_version=cls_res["model_version"],
            summary=f"Class={cls_res['predicted_class']} ({cls_res['confidence']}), Objects={len(det_res['detections'])}",
        )

        if not incident:
            run.overall_status = "completed"
            run.current_stage = "completed_no_incident"
            run.stages_json = stages
            run.total_latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            run.completed_at = datetime.now(timezone.utc)
            db.commit()
            return run

        # Stage 4 & 5: Duplicate Detection & Incident Matching
        st = _now_iso()
        run.current_stage = "duplicate_detection"
        img_hash = compute_dhash(raw_bytes=raw_bytes, inline_data_uri=inline_uri)
        img_hist = compute_hsv_histogram(raw_bytes=raw_bytes, inline_data_uri=inline_uri)
        dup_matches = evaluate_duplicates_for_incident(
            db,
            source_incident=incident,
            source_report=report,
            source_image_hash=img_hash,
            source_image_hist=img_hist,
        )
        _record_stage(
            stages,
            stage="duplicate_detection",
            status="completed",
            started_at=st,
            model_version="FG-MultiSignal-3.0.0",
            summary=f"Evaluated nearby incidents; found {len(dup_matches)} candidate match(es).",
        )

        # Stage 6: Severity Assessment
        st = _now_iso()
        run.current_stage = "severity_assessment"
        linked_count = (
            db.scalar(
                select(func.count())
                .select_from(IncidentReport)
                .where(IncidentReport.incident_id == incident.id)
            )
            or 1
        )
        sev_res = assess_flood_severity(
            category=incident.category,
            title=incident.title,
            description=incident.summary,
            linked_report_count=int(linked_count),
            verified_evidence_count=1 if quality_res.get("is_valid") else 0,
            classifier_result=cls_res,
            quality_result=quality_res,
        )
        vis_sev_rec = visual_severity_service.evaluate(
            db,
            incident=incident,
            report=report,
            raw_bytes=raw_bytes,
            inline_data_uri=inline_uri,
        )
        corrob_rec = crowd_corroboration_service.evaluate_for_incident(db, incident=incident)
        asset = db.scalar(select(MediaAsset).where(MediaAsset.report_id == report.id))
        auth_rec = evidence_authenticity_service.evaluate(
            db,
            report=report,
            asset=asset,
            raw_bytes=raw_bytes,
            inline_data_uri=inline_uri,
        )
        _record_stage(
            stages,
            stage="severity_assessment",
            status="completed",
            started_at=st,
            model_version="severity-v3.0",
            summary=f"Severity={sev_res['severity_level']}, EmergencyOverride={sev_res['emergency_override']}",
        )

        # Stage 7: Geospatial Exposure & Terrain Analysis
        st = _now_iso()
        run.current_stage = "geospatial_exposure"
        exposure_res = analyze_exposure(db, incident)
        hotspot_res = compute_hotspot_proximity_score(db, incident)
        terrain_res = analyze_corridor_terrain(db, incident)
        _record_stage(
            stages,
            stage="geospatial_exposure",
            status="completed",
            started_at=st,
            model_version="spatial-v3.1",
            summary=f"{exposure_res['status_message'][:90]} | Terrain: {terrain_res['status']}",
        )

        # Stage 8: Priority Recommendation (v3.1 Uncertainty + Freshness + Baseline Comparison)
        st = _now_iso()
        run.current_stage = "priority_recommendation"
        ward = db.get(Ward, incident.ward_id)
        missing_signals: list[str] = []
        if not exposure_res.get("exposure_dataset_available"):
            missing_signals.append("population_exposure_dataset")
        if not quality_res.get("is_valid"):
            missing_signals.append("visual_media_evidence")
        if terrain_res.get("status") != "AVAILABLE":
            missing_signals.append("terrain_elevation_dataset")
        ref_obs_ts = (
            report.client_captured_at
            if (report.is_delayed_offline_submission and report.client_captured_at)
            else report.reported_at
        )
        created_ts = (
            ref_obs_ts
            if ref_obs_ts.tzinfo is not None
            else ref_obs_ts.replace(tzinfo=timezone.utc)
        )
        report_age_mins = max(0.0, (datetime.now(timezone.utc) - created_ts).total_seconds() / 60.0)
        is_ack = incident.status in {"VERIFIED", "ASSIGNED", "RESPONSE_IN_PROGRESS", "RESOLVED", "CLOSED"}

        sev_override_final = bool(sev_res["emergency_override"] or bool(multilingual_res["urgency_keywords"]))
        sev_res_for_priority = {
            **sev_res,
            "emergency_override": sev_override_final,
        }

        fpi_res = compute_phase3_priority(
            severity_result=sev_res_for_priority,
            exposure_result=exposure_res,
            hotspot_result=hotspot_res,
            ward_drainage_score=ward.drainage_bottleneck_score if ward else 70,
            segmentation_result=seg_res,
            classifier_result=cls_res,
            linked_report_count=int(linked_count),
            missing_signals=missing_signals,
            report_age_minutes=report_age_mins,
            is_acknowledged=is_ack,
        )
        explanation_obj = build_priority_explanation(
            fpi_score=fpi_res.fpi_score,
            rank_band=fpi_res.rank_band,
            factors=fpi_res.factors,
            emergency_override=fpi_res.emergency_override_applied,
            ruleset_version=intelligence_config.ruleset_version,
        )
        _record_stage(
            stages,
            stage="priority_recommendation",
            status="completed",
            started_at=st,
            model_version=intelligence_config.ruleset_version,
            summary=f"FPI={fpi_res.fpi_score} ({fpi_res.rank_band})",
        )

        # Stage 9: Jurisdiction Recommendation
        st = _now_iso()
        run.current_stage = "jurisdiction_recommendation"
        rec_dept = CATEGORY_DEFAULT_DEPT.get(incident.category, "BBMP_SWD")
        _record_stage(
            stages,
            stage="jurisdiction_recommendation",
            status="completed",
            started_at=st,
            model_version="jurisdiction-v1.0",
            summary=f"Advisory dept {rec_dept} (requires operator verification).",
        )

        # Persist versioned AIAssessment & RiskAssessment (never overwrite previous versions!)
        prev_ai_ver = (
            db.scalar(
                select(func.max(AIAssessment.version_number)).where(
                    AIAssessment.incident_id == incident.id
                )
            )
            or 0
        )
        prev_risk_ver = (
            db.scalar(
                select(func.max(RiskAssessment.version_number)).where(
                    RiskAssessment.incident_id == incident.id
                )
            )
            or 0
        )

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        limitations = list(
            dict.fromkeys(
                cls_res["limitations"]
                + seg_res["limitations"]
                + sev_res["limitations"]
            )
        )

        top_dup = dup_matches[0] if dup_matches else None

        new_ai = AIAssessment(
            incident_id=incident.id,
            version_number=int(prev_ai_ver) + 1,
            vision_model_version=f"{cls_res['model_name']}@{cls_res['model_version']}",
            detected_depth_cm_estimate=None,  # Unknown/unmeasurable from uncalibrated 2D photos — never emit 0cm
            depth_uncertainty_cm=None,
            water_coverage_pct=int(round(seg_res.get("visible_water_region_pct") or 0)),
            detected_category=cls_res["predicted_class"],
            severity_recommendation=sev_res["legacy_severity"],
            confidence_score=float(cls_res["confidence"]),
            exposure_range_min=int(exposure_res["exposure_range_min"]),
            exposure_range_max=int(exposure_res["exposure_range_max"]),
            critical_assets_nearby=[
                h["name"] for h in exposure_res["spatial_context"]["nearby_historical_hotspots"]
            ] or [f"{ward.name if ward else 'Bengaluru'} Corridor"],
            duplicate_cluster_id=top_dup["candidate_reference_code"] if top_dup else None,
            duplicate_similarity_score=top_dup["similarity_score"] if top_dup else None,
            explanation_summary=(
                f"AI ADVISORY ONLY: Scene classified as '{cls_res['predicted_class']}' "
                f"(conf {int(cls_res['confidence'] * 100)}%). {seg_res['estimation_label']}"
            ),
            is_advisory_only=True,
            processing_status="completed",
            inference_latency_ms=latency_ms,
            quality_json=quality_res,
            objects_detected_json=det_res["detections"],
            segmentation_json=seg_res,
            limitations_json=limitations,
            evidence_provenance_json={
                "observed_evidence": sev_res["observed_evidence"],
                "severity_assessment": sev_res,
                "exposure_analysis": exposure_res,
                "terrain_analysis": terrain_res,
                "multilingual_analysis": multilingual_res,
                "priority_v2": fpi_res.phase11_v2,
                "priority_explanation": explanation_obj,
                "granular_scene_class": cls_res.get("granular_scene_class"),
                "condition_flags": cls_res.get("condition_flags", []),
                "glare_ratio": cls_res.get("glare_ratio", 0.0),
                "visual_severity_indicator": vis_sev_rec.severity_indicator,
                "corroboration_level": corrob_rec.corroboration_level,
                "authenticity_status": auth_rec.status,
                "depth_estimation_status": "DEPTH_NOT_ESTIMABLE",
                "observation_freshness_status": (
                    "DELAYED_OFFLINE_EVIDENCE" if report.is_delayed_offline_submission else "LIVE_SUBMISSION"
                ),
            },
        )
        db.add(new_ai)

        new_risk = RiskAssessment(
            incident_id=incident.id,
            version_number=int(prev_risk_ver) + 1,
            life_safety_severity_score=fpi_res.life_safety_severity_score,
            potential_exposure_score=fpi_res.potential_exposure_score,
            flood_intensity_score=fpi_res.flood_intensity_score,
            critical_infra_impact_score=fpi_res.critical_infra_impact_score,
            evidence_confidence_score=fpi_res.evidence_confidence_score,
            emergency_override_applied=fpi_res.emergency_override_applied,
            emergency_override_reason=fpi_res.emergency_override_reason,
            fpi_score=fpi_res.fpi_score,
            rank_band=fpi_res.rank_band,
            weights_used=fpi_res.weights_used,
            weights_disclaimer=fpi_res.weights_disclaimer,
            factors=fpi_res.factors,
            explanation=fpi_res.explanation,
        )
        db.add(new_risk)

        # Update advisory FPI on incident (never auto-closes or replaces operator verification!)
        incident.fpi_score = fpi_res.fpi_score
        incident.rank_band = fpi_res.rank_band
        if sev_override_final:
            incident.severity = "critical"
        incident.updated_at = datetime.now(timezone.utc)

        db.add(
            ResponseEvent(
                incident_id=incident.id,
                report_id=report.id,
                actor_name="FLOODGUARD AI Pipeline (Advisory)",
                actor_role="AI_ADVISORY",
                event_type="ai_assessed",
                title=f"AI Advisory v{int(prev_ai_ver) + 1} Ready (FPI {fpi_res.fpi_score})",
                description=(
                    f"Advisory class: {cls_res['predicted_class']}. "
                    f"{'EMERGENCY REVIEW OVERRIDE TRIGGERED. ' if fpi_res.emergency_override_applied else ''}"
                    f"Human operator verification required."
                ),
                is_public_to_citizen=True,
            )
        )

        run.overall_status = "completed"
        run.current_stage = "ready_for_operator_review"
        run.stages_json = stages
        run.total_latency_ms = latency_ms
        run.completed_at = datetime.now(timezone.utc)
        db.commit()
        return run

    except Exception as exc:
        logger.exception("AI pipeline error (report preserved safely)", extra={"extra_fields": {"report_id": str(report_id), "error": str(exc)}})
        db.rollback()
        run_ref = db.get(AIPipelineRun, run.id)
        if run_ref:
            run_ref.overall_status = "failed"
            run_ref.error_message = str(exc)
            run_ref.stages_json = stages
            run_ref.retry_count += 1
            run_ref.total_latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            run_ref.completed_at = datetime.now(timezone.utc)
            db.commit()
            return run_ref
        raise


def run_intelligence_pipeline_background(report_id: uuid.UUID) -> None:
    """Entrypoint for FastAPI BackgroundTasks with its own isolated DB session."""
    SessionFactory = get_session_factory()
    with SessionFactory() as db:
        try:
            run_intelligence_pipeline_sync(db, report_id=report_id)
        except Exception:
            # Never crash background worker or lose the original report
            pass
