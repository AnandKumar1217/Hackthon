from datetime import datetime, timedelta, timezone
from typing import Any

from app.simulation.base import (
    IFloodSimulationEngine,
    SimulationEngineMetadata,
    SimulationRunOutput,
)

DEMO_SIMULATION_LIMITATIONS = [
    "NON-VALIDATED ILLUSTRATIVE SCENARIO: Uses relative terrain/drainage vulnerability heuristic only.",
    "Does NOT solve shallow-water 2D momentum or pressurized storm-sewer manhole equations.",
    "Cannot be used to certify road safety, issue evacuation orders, or predict exact physical water depth.",
]


class DemonstrationScenarioEngine(IFloodSimulationEngine):
    """
    Terrain-aware Illustrative Scenario Engine.
    Strictly separates rainfall intensity (mm/hr) from total accumulated rainfall (mm),
    deterministically evaluates relative low-lying accumulation zones across Bengaluru wards,
    and explicitly flags all outputs as NON_VALIDATED_DEMONSTRATION.
    """

    metadata = SimulationEngineMetadata(
        engine_code="fg_demo_scenario_v5",
        name="FLOODGUARD Demonstration Scenario Engine",
        provider="FLOODGUARD Research Prototype",
        licence="Internal Demonstration Only",
        engine_type="conceptual_terrain_runoff_proxy",
        validation_status="NON_VALIDATED_DEMONSTRATION",
        requirements={
            "dem": "Copernicus GLO-90 Elevation Samples + Bengaluru Ward Centroids",
            "rainfall": "Configured Scenario mm/hr and Duration (min)",
            "calibration": "None (illustrative prototype — not calibrated against Bengaluru gauge hydrographs)",
        },
        limitations=DEMO_SIMULATION_LIMITATIONS,
        deployment_status="active_demo",
    )

    def is_available(self) -> tuple[bool, str | None]:
        return True, None

    def run_scenario(
        self,
        *,
        scenario: Any,
        wards: list[Any],
        incidents: list[Any],
        elevation_features: list[Any],
    ) -> SimulationRunOutput:
        intensity = float(scenario.rainfall_intensity_mm_hr)
        dur_min = int(scenario.duration_minutes)
        total_mm = round(intensity * (dur_min / 60.0), 2)

        init_cond = scenario.initial_conditions_json or {}
        soil_moisture = float(init_cond.get("initial_soil_moisture_pct", 55.0))
        blockage = float(init_cond.get("drain_blockage_factor", 0.25))
        target_ward_id = str(scenario.target_ward_id) if scenario.target_ward_id else None

        dem_by_name = {f.name.split(" (")[0].lower(): f.elevation_meters for f in elevation_features if f.elevation_meters}

        zones: list[dict[str, Any]] = []
        for w in wards:
            if target_ward_id and str(w.id) != target_ward_id:
                continue
            # Lower elevation & higher drainage bottleneck amplify illustrative accumulation index
            elev = w.elevation_meters
            for key, val in dem_by_name.items():
                if key in w.name.lower() or w.name.lower().split()[0] in key:
                    elev = val
                    break

            elev_factor = max(0.25, min(1.35, (925.0 - elev) / 40.0 + 0.55))
            drain_factor = (w.drainage_bottleneck_score / 100.0) * (1.0 + blockage * 0.55)
            moisture_factor = 0.75 + (soil_moisture / 100.0) * 0.45
            rainfall_factor = min(2.0, (total_mm / 65.0) * 0.65 + (intensity / 60.0) * 0.55)

            active_here = sum(1 for inc in incidents if str(inc.ward_id) == str(w.id))
            rel_index = round(min(100.0, rainfall_factor * elev_factor * drain_factor * moisture_factor * 52.0 + active_here * 4.0), 1)

            if rel_index < 24.0:
                tier = "LOW"
            elif rel_index < 48.0:
                tier = "MODERATE"
            elif rel_index < 74.0:
                tier = "HIGH"
            else:
                tier = "EXTREME"

            radius_m = round(220.0 + (rel_index / 100.0) * 680.0, 1)
            zones.append(
                {
                    "zone_id": f"zone-{w.code}",
                    "ward_id": str(w.id),
                    "ward_name": w.name,
                    "zone": w.zone,
                    "latitude": w.latitude,
                    "longitude": w.longitude,
                    "map_x": w.map_x,
                    "map_y": w.map_y,
                    "elevation_meters": elev,
                    "relative_accumulation_index": rel_index,
                    "accumulation_tier": tier,
                    "estimated_spread_radius_m": radius_m,
                    "flow_vector_dx": 0.42 if w.latitude > 12.93 else 0.18,
                    "flow_vector_dz": 0.35 if w.longitude < 77.65 else 0.12,
                    "uncertainty_note": "Illustrative corridor accumulation index (±35% structural uncertainty)",
                }
            )

        # Generate 6 deterministic scenario timeline frames separated strictly from observation timestamps
        start_dt = scenario.scenario_start_time
        if start_dt.tzinfo is None:
            start_dt = start_dt.replace(tzinfo=timezone.utc)
        total_sim_min = int(scenario.simulation_duration_minutes or max(dur_min, 120))
        step_min = max(10, total_sim_min // 5)
        frames: list[dict[str, Any]] = []
        # Hydrograph-like illustrative rise during rainfall duration and gradual recession after rain stops
        for step in range(6):
            elapsed = step * step_min
            frame_dt = start_dt + timedelta(minutes=elapsed)
            if elapsed == 0:
                accum_ratio = 0.08
                rain_active = True
            elif elapsed <= dur_min:
                accum_ratio = round(min(1.0, 0.15 + 0.85 * (elapsed / max(1, dur_min))), 3)
                rain_active = True
            else:
                recession = (elapsed - dur_min) / max(1, total_sim_min - dur_min)
                accum_ratio = round(max(0.35, 1.0 - 0.52 * recession), 3)
                rain_active = False

            cumulative_rain_mm = round(min(total_mm, intensity * (min(elapsed, dur_min) / 60.0)), 2)
            frames.append(
                {
                    "frame_index": step,
                    "offset_minutes": elapsed,
                    "label": f"T+{elapsed}m",
                    "scenario_timestamp": frame_dt.isoformat(),
                    "timestamp_classification": "SIMULATED_SCENARIO_TIME",
                    "rain_active": rain_active,
                    "instantaneous_intensity_mm_hr": intensity if rain_active else 0.0,
                    "cumulative_rainfall_mm": cumulative_rain_mm,
                    "water_spread_factor": accum_ratio,
                }
            )

        high_ext = [z for z in zones if z["accumulation_tier"] in {"HIGH", "EXTREME"}]
        summary = {
            "total_zones_evaluated": len(zones),
            "high_or_extreme_zones": len(high_ext),
            "peak_relative_index": max((z["relative_accumulation_index"] for z in zones), default=0.0),
            "mean_relative_index": round(sum(z["relative_accumulation_index"] for z in zones) / max(1, len(zones)), 1),
            "rainfall_intensity_mm_hr": intensity,
            "rainfall_duration_minutes": dur_min,
            "total_scenario_rainfall_mm": total_mm,
            "damage_or_evacuation_estimates": "UNAVAILABLE (No validated census/building-loss model connected)",
        }

        layer_features = [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [z["longitude"], z["latitude"]]},
                "properties": {
                    "zone_id": z["zone_id"],
                    "ward_name": z["ward_name"],
                    "accumulation_tier": z["accumulation_tier"],
                    "relative_accumulation_index": z["relative_accumulation_index"],
                    "radius_m": z["estimated_spread_radius_m"],
                    "validation_status": "NON_VALIDATED_DEMONSTRATION",
                },
            }
            for z in zones
        ]

        return SimulationRunOutput(
            engine_name=self.metadata.name,
            model_version="v5.0-demo-conceptual",
            validation_status=self.metadata.validation_status,
            spatial_resolution="Copernicus GLO-90 (90m) + Ward Centroid Corridors",
            accumulated_zones=zones,
            timeline_frames=frames,
            summary_metrics=summary,
            uncertainty_metadata={
                "classification": "ILLUSTRATIVE_SCENARIO_ESTIMATE",
                "relative_index_uncertainty_pct": 35,
                "calibration_status": "Uncalibrated",
                "note": "Modelled accumulation zones indicate theoretical low-lying drainage pressure given user assumptions, not verified floodwater extent.",
            },
            limitations=DEMO_SIMULATION_LIMITATIONS,
            layers=[
                {
                    "layer_name": f"{scenario.name} — Modelled Accumulation Zones",
                    "layer_type": "scenario_water_accumulation",
                    "geojson_payload": {"type": "FeatureCollection", "features": layer_features},
                    "provenance_json": {
                        "scenario_code": scenario.code,
                        "model_version": "v5.0-demo-conceptual",
                        "validation_status": "NON_VALIDATED_DEMONSTRATION",
                        "crs": "EPSG:4326",
                    },
                }
            ],
        )
