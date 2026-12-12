from datetime import datetime, timezone
import logging
import time
import uuid

from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.database import get_session_factory
from app.models import (
    GeospatialDataset,
    GeospatialFeature,
    Incident,
    SimulationInput,
    SimulationJob,
    SimulationLayer,
    SimulationModelRegistry,
    SimulationResult,
    SimulationScenario,
    Ward,
)
from app.simulation.base import IFloodSimulationEngine
from app.simulation.demo_engine import DemonstrationScenarioEngine
from app.simulation.historical_replay import HistoricalReplayEngine
from app.simulation.infrastructure_exposure import evaluate_infrastructure_exposure
from app.simulation.road_impact import evaluate_road_impacts
from app.simulation.swmm_adapter import EPASWMMAdapter

logger = logging.getLogger("floodguard.simulation")

SIMULATION_ENGINES: dict[str, IFloodSimulationEngine] = {
    e.metadata.engine_code: e
    for e in [DemonstrationScenarioEngine(), HistoricalReplayEngine(), EPASWMMAdapter()]
}


def ensure_simulation_registry_seeded(db: Session) -> None:
    now = datetime.now(timezone.utc)
    for code, engine in SIMULATION_ENGINES.items():
        meta = engine.metadata
        existing = db.scalar(
            select(SimulationModelRegistry).where(SimulationModelRegistry.engine_code == code)
        )
        ok, _ = engine.is_available()
        status = meta.deployment_status if ok else "adapter_ready_unavailable"
        if existing is None:
            db.add(
                SimulationModelRegistry(
                    engine_code=meta.engine_code,
                    name=meta.name,
                    provider=meta.provider,
                    licence=meta.licence,
                    engine_type=meta.engine_type,
                    validation_status=meta.validation_status,
                    requirements_json=meta.requirements,
                    limitations_json=meta.limitations,
                    deployment_status=status,
                    last_updated=now,
                )
            )
    db.commit()


def ensure_default_scenarios_seeded(db: Session) -> None:
    ensure_simulation_registry_seeded(db)
    existing = db.scalars(select(SimulationScenario)).all()
    if existing:
        return

    now = datetime.now(timezone.utc)
    presets = [
        {
            "code": "SCN-LIGHT-18",
            "name": "Scenario A — Light Monsoon Shower (18 mm/hr, 60 min)",
            "preset_type": "light",
            "rainfall_intensity_mm_hr": 18.0,
            "duration_minutes": 60,
            "simulation_duration_minutes": 120,
            "assumptions_json": [
                "Uniform 18 mm/hr over 60 min (18 mm total scenario accumulation)",
                "Illustrative baseline soil saturation (45%)",
            ],
            "initial_conditions_json": {"initial_soil_moisture_pct": 45.0, "drain_blockage_factor": 0.15},
        },
        {
            "code": "SCN-MOD-32",
            "name": "Scenario B — Moderate Evening Rain (32 mm/hr, 90 min)",
            "preset_type": "moderate",
            "rainfall_intensity_mm_hr": 32.0,
            "duration_minutes": 90,
            "simulation_duration_minutes": 150,
            "assumptions_json": [
                "32 mm/hr intensity for 90 min (48 mm total scenario accumulation)",
                "Assumes 25% illustrative secondary drain siltation",
            ],
            "initial_conditions_json": {"initial_soil_moisture_pct": 55.0, "drain_blockage_factor": 0.25},
        },
        {
            "code": "SCN-HEAVY-54",
            "name": "Scenario C — Heavy Monsoon Burst (54 mm/hr, 120 min)",
            "preset_type": "heavy",
            "rainfall_intensity_mm_hr": 54.0,
            "duration_minutes": 120,
            "simulation_duration_minutes": 180,
            "assumptions_json": [
                "54 mm/hr intensity for 120 min (108 mm total scenario accumulation)",
                "Non-validated Bengaluru valley drainage pressure scenario",
            ],
            "initial_conditions_json": {"initial_soil_moisture_pct": 70.0, "drain_blockage_factor": 0.35},
        },
        {
            "code": "SCN-EXTREME-82",
            "name": "Scenario D — Extreme Cloudburst Stress (82 mm/hr, 180 min)",
            "preset_type": "extreme",
            "rainfall_intensity_mm_hr": 82.0,
            "duration_minutes": 180,
            "simulation_duration_minutes": 240,
            "assumptions_json": [
                "82 mm/hr extreme intensity for 180 min (246 mm total scenario accumulation)",
                "Worst-case illustrative stress test; NOT a calibrated flood prediction",
            ],
            "initial_conditions_json": {"initial_soil_moisture_pct": 85.0, "drain_blockage_factor": 0.5},
        },
    ]

    created = []
    for p in presets:
        total_mm = round(p["rainfall_intensity_mm_hr"] * (p["duration_minutes"] / 60.0), 2)
        sc = SimulationScenario(
            code=p["code"],
            name=p["name"],
            preset_type=p["preset_type"],
            rainfall_intensity_mm_hr=p["rainfall_intensity_mm_hr"],
            duration_minutes=p["duration_minutes"],
            total_rainfall_mm=total_mm,
            scenario_start_time=now,
            simulation_duration_minutes=p["simulation_duration_minutes"],
            geographic_area_json={"scope": "All Demo Bengaluru Wards"},
            initial_conditions_json=p["initial_conditions_json"],
            assumptions_json=p["assumptions_json"],
            created_by_name="System Seeder",
            created_at=now,
        )
        db.add(sc)
        created.append(sc)
    db.flush()

    # Pre-run Scenarios B & C cleanly so initial Digital Twin + comparison views are immediately populated
    for sc in created[1:3]:
        job = SimulationJob(
            scenario_id=sc.id,
            engine_code="fg_demo_scenario_v5",
            status="queued",
            triggered_by_name="System Seeder",
        )
        db.add(job)
        db.flush()
        execute_simulation_job_sync(db, job.id)
    db.commit()


def execute_simulation_job_sync(db: Session, job_id: uuid.UUID) -> SimulationJob:
    job = db.get(SimulationJob, job_id)
    if not job:
        raise ValueError("Simulation job not found.")
    if job.status == "cancelled":
        return job

    scenario = db.get(SimulationScenario, job.scenario_id)
    if not scenario:
        job.status = "failed"
        job.error_message = "Parent scenario missing."
        db.commit()
        return job

    t0 = time.perf_counter()
    job.status = "running"
    db.commit()

    try:
        engine = SIMULATION_ENGINES.get(job.engine_code)
        if not engine:
            raise ValueError(f"Unknown simulation engine '{job.engine_code}'.")
        ok, reason = engine.is_available()
        if not ok:
            raise RuntimeError(reason or "Selected simulation engine is unavailable.")

        wards = db.scalars(select(Ward)).all()
        incidents = db.scalars(select(Incident).where(Incident.deleted_at.is_(None))).all()
        elev_feats = db.scalars(
            select(GeospatialFeature).where(GeospatialFeature.feature_type == "elevation_sample")
        ).all()

        # Record provenance inputs used by this run
        datasets = db.scalars(select(GeospatialDataset)).all()
        for ds in datasets:
            db.add(
                SimulationInput(
                    job_id=job.id,
                    input_type=ds.category,
                    dataset_key=ds.dataset_key,
                    dataset_version=ds.dataset_version,
                    licence=ds.licence,
                    crs=ds.normalized_crs,
                    spatial_resolution=ds.spatial_resolution,
                    availability_status=ds.status,
                    provenance_json={"provider": ds.original_provider, "missing_note": ds.missing_data_note},
                )
            )

        out = engine.run_scenario(
            scenario=scenario,
            wards=wards,
            incidents=incidents,
            elevation_features=elev_feats,
        )

        # Re-check cancellation before committing results
        db.refresh(job)
        if job.status == "cancelled":
            return job

        prev_max_ver = (
            db.scalar(
                select(func.max(SimulationResult.version_number)).where(
                    SimulationResult.scenario_id == scenario.id
                )
            )
            or 0
        )

        road_eval = evaluate_road_impacts(
            db,
            job_id=job.id,
            scenario_id=scenario.id,
            zones=out.accumulated_zones,
            incidents=incidents,
        )
        fac_eval = evaluate_infrastructure_exposure(
            db,
            job_id=job.id,
            scenario_id=scenario.id,
            zones=out.accumulated_zones,
        )

        summary = {
            **out.summary_metrics,
            "road_impact_status": road_eval["status"],
            "road_impact_count": road_eval["count"],
            "facility_exposure_status": fac_eval["status"],
            "facility_exposure_count": fac_eval["count"],
        }

        res_row = SimulationResult(
            scenario_id=scenario.id,
            job_id=job.id,
            version_number=int(prev_max_ver) + 1,
            engine_name=out.engine_name,
            model_version=out.model_version,
            validation_status=out.validation_status,
            spatial_resolution=out.spatial_resolution,
            accumulated_zones_json=out.accumulated_zones,
            timeline_frames_json=out.timeline_frames,
            summary_metrics_json=summary,
            uncertainty_metadata_json=out.uncertainty_metadata,
            limitations_json=out.limitations,
            computed_at=datetime.now(timezone.utc),
        )
        db.add(res_row)

        for layer in out.layers:
            db.add(
                SimulationLayer(
                    scenario_id=scenario.id,
                    job_id=job.id,
                    layer_name=layer["layer_name"],
                    layer_type=layer["layer_type"],
                    geojson_payload=layer["geojson_payload"],
                    provenance_json=layer["provenance_json"],
                )
            )

        job.status = "completed"
        job.latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        return job
    except Exception as exc:
        logger.warning("Simulation job %s failed cleanly: %s", job_id, exc)
        job.status = "failed"
        job.error_message = str(exc)
        job.latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        return job


def execute_simulation_job_background(job_id: uuid.UUID) -> None:
    SessionFactory = get_session_factory()
    with SessionFactory() as db:
        execute_simulation_job_sync(db, job_id)
