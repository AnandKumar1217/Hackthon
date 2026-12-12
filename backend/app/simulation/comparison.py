from datetime import datetime, timezone
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models import (
    InfrastructureExposure,
    RoadImpactAssessment,
    ScenarioComparison,
    SimulationResult,
    SimulationScenario,
)


def compare_scenarios_service(
    db: Session,
    *,
    scenario_ids: list[uuid.UUID],
    actor_name: str = "system",
    persist: bool = False,
) -> dict[str, Any]:
    """
    Compare 2+ flood scenarios side by side without inventing unavailable damage or evacuation figures.
    """
    if len(scenario_ids) < 2:
        raise ValueError("Select at least two scenarios to compare.")

    entries = []
    for sid in scenario_ids:
        sc = db.get(SimulationScenario, sid)
        if not sc:
            raise ValueError(f"Scenario {sid} not found.")
        latest_res = db.scalar(
            select(SimulationResult)
            .where(SimulationResult.scenario_id == sc.id)
            .order_by(desc(SimulationResult.version_number))
        )
        road_impacts = (
            db.scalars(
                select(RoadImpactAssessment).where(RoadImpactAssessment.job_id == latest_res.job_id)
            ).all()
            if latest_res
            else []
        )
        fac_exposures = (
            db.scalars(
                select(InfrastructureExposure).where(InfrastructureExposure.job_id == latest_res.job_id)
            ).all()
            if latest_res
            else []
        )
        impacted_roads = sum(
            1
            for r in road_impacts
            if r.impact_classification in {"CONFIRMED_CLOSURE", "REPORTED_WATERLOGGING", "MODELLED_POTENTIAL_IMPACT"}
        )
        exposed_facs = sum(1 for f in fac_exposures if f.intersects_scenario_zone)
        metrics = latest_res.summary_metrics_json if latest_res else {}
        entries.append(
            {
                "scenario_id": str(sc.id),
                "code": sc.code,
                "name": sc.name,
                "preset_type": sc.preset_type,
                "rainfall_intensity_mm_hr": sc.rainfall_intensity_mm_hr,
                "duration_minutes": sc.duration_minutes,
                "total_rainfall_mm": sc.total_rainfall_mm,
                "has_result": latest_res is not None,
                "validation_status": latest_res.validation_status if latest_res else "NOT_RUN_YET",
                "high_or_extreme_zones": metrics.get("high_or_extreme_zones", 0),
                "peak_relative_index": metrics.get("peak_relative_index", 0.0),
                "mean_relative_index": metrics.get("mean_relative_index", 0.0),
                "potentially_affected_roads": impacted_roads if road_impacts else "UNAVAILABLE",
                "potentially_exposed_facilities": exposed_facs if fac_exposures else "UNAVAILABLE",
                "damage_estimate_status": "UNAVAILABLE (No validated asset-damage curve connected)",
                "uncertainty_note": (
                    (latest_res.uncertainty_metadata_json or {}).get("note", "Uncalibrated demonstration")
                    if latest_res
                    else "Scenario has not been executed yet."
                ),
            }
        )

    deltas = {}
    if len(entries) >= 2:
        base, comp = entries[0], entries[-1]
        deltas = {
            "baseline_scenario": base["name"],
            "comparison_scenario": comp["name"],
            "rainfall_total_delta_mm": round(comp["total_rainfall_mm"] - base["total_rainfall_mm"], 2),
            "high_extreme_zone_delta": comp["high_or_extreme_zones"] - base["high_or_extreme_zones"],
            "peak_index_delta": round(comp["peak_relative_index"] - base["peak_relative_index"], 1),
        }

    comparison_id = None
    if persist:
        rec = ScenarioComparison(
            name=" vs ".join(e["code"] for e in entries[:3]),
            scenario_ids_json=[str(sid) for sid in scenario_ids],
            comparison_metrics_json={"scenarios": entries, "deltas": deltas},
            created_by_name=actor_name,
            created_at=datetime.now(timezone.utc),
        )
        db.add(rec)
        db.commit()
        comparison_id = str(rec.id)

    return {
        "comparison_id": comparison_id,
        "validation_disclosure": "What-If relative scenario comparison only — NOT validated physical inundation predictions.",
        "scenarios": entries,
        "deltas": deltas,
    }
