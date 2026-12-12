"""
Part 2.2: Reference-Object-Based Visual Flood Severity Indicator Service.
Evaluates detected reference objects (cars, two-wheelers, auto-rickshaws, pedestrians,
road curbs/infrastructure) and visual lower-frame water occlusion indicators.
NEVER converts visual occlusion into exact centimetre water depth claims.
"""
from datetime import datetime, timezone
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.intelligence.image.classifier import flood_classifier
from app.intelligence.image.detector import flood_detector
from app.intelligence.image.quality import assess_image_quality
from app.intelligence.image.segmentation import water_segmenter
from app.models import CitizenReport, Incident, VisualSeverityAssessment

SEVERITY_INDICATORS: tuple[str, ...] = (
    "DEPTH_NOT_ESTIMABLE",
    "SHALLOW_WATER_INDICATOR",
    "MODERATE_WATER_INDICATOR",
    "SEVERE_INUNDATION_INDICATOR",
    "CRITICAL_VISUAL_HAZARD_INDICATOR",
)


class ReferenceObjectSeverityService:
    model_version = "RefObjSeverity-v1.0-heuristic"

    def evaluate(
        self,
        db: Session,
        *,
        incident: Incident,
        report: CitizenReport | None = None,
        raw_bytes: bytes | None = None,
        inline_data_uri: str | None = None,
    ) -> VisualSeverityAssessment:
        now = datetime.now(timezone.utc)
        q = assess_image_quality(raw_bytes=raw_bytes, inline_data_uri=inline_data_uri)
        cls_out = flood_classifier.classify(
            raw_bytes=raw_bytes,
            inline_data_uri=inline_data_uri,
            reported_category=incident.category,
            quality_result=q,
        )
        det_out = flood_detector.detect(
            raw_bytes=raw_bytes,
            inline_data_uri=inline_data_uri,
            quality_result=q,
        )
        seg_out = water_segmenter.segment(
            raw_bytes=raw_bytes,
            inline_data_uri=inline_data_uri,
            quality_result=q,
        )

        detections = det_out.get("detections", [])
        water_pct = float(seg_out.get("visible_water_region_pct") or 0.0)
        condition_flags = list(cls_out.get("condition_flags", []))
        scene_cls = cls_out.get("granular_scene_class") or cls_out.get("predicted_class", "uncertain_classification")

        # Extract meaningful street reference candidates
        ref_objs: list[dict[str, Any]] = []
        occlusion_notes: list[str] = []
        has_vehicle = False
        for d in detections:
            lbl = d.get("label", "")
            bbox = d.get("bbox_norm", [0, 0, 0, 0])
            if lbl in {"vehicle_candidate", "road_corridor_edge", "road_infrastructure_region", "visible_obstacle_candidate"}:
                ref_type = "vehicle_or_two_wheeler" if "vehicle" in lbl else "road_curb_or_edge"
                if ref_type == "vehicle_or_two_wheeler":
                    has_vehicle = True
                ref_objs.append(
                    {
                        "object_class": ref_type,
                        "detector_label": lbl,
                        "confidence": d.get("confidence", 0.0),
                        "bbox_norm": bbox,
                    }
                )

        # Compute conservative qualitative indicator ONLY (never physical cm)
        q_score = 0.0 if q.get("is_corrupted") else round(
            max(0.1, 0.9 - (0.35 if q.get("is_blurry") else 0.0) - (0.25 if q.get("is_low_light") else 0.0)),
            2,
        )

        if not raw_bytes and not inline_data_uri:
            indicator = "DEPTH_NOT_ESTIMABLE"
            occlusion_notes.append("No visual image uploaded; physical depth cannot be estimated.")
        elif scene_cls in {"wet_road_reflections", "wet_asphalt", "insufficient_visibility_screenshot"} or (
            cls_out.get("predicted_class") == "non_flood_image"
        ):
            indicator = "DEPTH_NOT_ESTIMABLE"
            occlusion_notes.append(
                f"Scene '{scene_cls}' does not substantiate deep standing inundation; physical depth cannot be estimated."
            )
        elif not has_vehicle and water_pct < 12.0:
            indicator = "DEPTH_NOT_ESTIMABLE"
            occlusion_notes.append("No reliable reference object (vehicle wheel / curb) clearly occluded by floodwater.")
        elif water_pct >= 52.0:
            indicator = "CRITICAL_VISUAL_HAZARD_INDICATOR" if (has_vehicle and water_pct >= 55.0) else "SEVERE_INUNDATION_INDICATOR"
            occlusion_notes.append(
                "Broad lower-frame water coverage alongside street objects indicates severe surface inundation or lower-body vehicle occlusion (exact depth cm unknown)."
            )
        elif has_vehicle and water_pct >= 28.0:
            indicator = "MODERATE_WATER_INDICATOR"
            occlusion_notes.append(
                "Detected vehicle candidate lower-frame overlap with visible water region suggests partial wheel/bumper visual occlusion (exact depth cm unknown)."
            )
        else:
            indicator = "SHALLOW_WATER_INDICATOR" if water_pct >= 12.0 else "DEPTH_NOT_ESTIMABLE"
            if indicator == "SHALLOW_WATER_INDICATOR":
                occlusion_notes.append("Localized curb/tire-edge surface water region observed; depth in cm cannot be measured from photo.")

        uncertainty_note = (
            "Single 2D images cannot measure water depth (cm), current speed, or road passability safely. "
            "Vehicle size, camera angle, reflections, and cropping create significant uncertainty."
        )

        existing = db.scalars(
            select(VisualSeverityAssessment).where(VisualSeverityAssessment.incident_id == incident.id)
        ).all()
        rec = VisualSeverityAssessment(
            incident_id=incident.id,
            report_id=report.id if report else None,
            version_number=len(existing) + 1,
            scene_classification=scene_cls,
            severity_indicator=indicator,
            reference_objects_json=ref_objs,
            occlusion_evidence_json=occlusion_notes,
            condition_flags_json=condition_flags,
            image_quality_score=q_score,
            confidence=round(float(cls_out.get("confidence", 0.35)), 3),
            uncertainty_note=uncertainty_note,
            human_review_recommended=True,
            model_version=f"{cls_out.get('model_version', 'demo')}+{self.model_version}",
            created_at=now,
        )
        db.add(rec)
        db.flush()
        return rec


visual_severity_service = ReferenceObjectSeverityService()
