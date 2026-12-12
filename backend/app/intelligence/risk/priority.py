from typing import Any

from app.intelligence.config import intelligence_config
from app.services.priority_engine import PriorityResult, compute_fpi_deterministic, compute_fpi_v2


def compute_phase3_priority(
    *,
    severity_result: dict[str, Any],
    exposure_result: dict[str, Any],
    hotspot_result: dict[str, Any],
    ward_drainage_score: int,
    segmentation_result: dict[str, Any],
    classifier_result: dict[str, Any],
    linked_report_count: int,
    missing_signals: list[str] | None = None,
    report_age_minutes: float = 0.0,
    is_acknowledged: bool = False,
    weights: dict[str, float] | None = None,
) -> PriorityResult:
    life_safety = float(severity_result["life_safety_score"])
    exposure_score = float(exposure_result["exposure_score"])

    water_pct = segmentation_result.get("visible_water_region_pct")
    water_signal = float(water_pct) if isinstance(water_pct, (int, float)) else 40.0
    flood_intensity = min(98.0, 0.65 * float(ward_drainage_score) + 0.35 * water_signal)

    infra_impact = min(
        98.0,
        max(float(hotspot_result.get("proximity_score", 35)), 75.0 if severity_result["emergency_override"] else 45.0),
    )

    cls_conf = float(classifier_result.get("confidence", 0.3))
    evidence_conf = min(95.0, cls_conf * 75.0 + min(20.0, linked_report_count * 6.0))

    v2 = compute_fpi_v2(
        life_safety_severity=life_safety,
        potential_exposure=exposure_score,
        flood_intensity=flood_intensity,
        critical_infra_impact=infra_impact,
        evidence_confidence=evidence_conf,
        credible_immediate_danger=bool(severity_result.get("emergency_override")),
        weights=weights,
        missing_signals=missing_signals,
        report_age_minutes=report_age_minutes,
        is_acknowledged=is_acknowledged,
    )
    res: PriorityResult = v2["baseline_v3_result"]
    res.fpi_score = v2["fpi_score"]
    res.rank_band = v2["rank_band"]
    res.phase11_v2 = {k: v for k, v in v2.items() if k != "baseline_v3_result"}
    res.explanation = f"[{intelligence_config.ruleset_version}] {v2['explanation']}"
    return res
