from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_optional_user, require_roles
from app.models import (
    AuditLog,
    InfrastructureExposure,
    RoadImpactAssessment,
    SimulationInput,
    SimulationJob,
    SimulationLayer,
    SimulationModelRegistry,
    SimulationResult,
    SimulationScenario,
    User,
    UserRole,
)
from app.simulation import (
    compare_scenarios_service,
    ensure_simulation_registry_seeded,
    execute_simulation_job_background,
)

router = APIRouter(prefix="/simulations", tags=["Phase 5 Flood Simulation & Scenarios"])


class ScenarioCreateRequest(BaseModel):
    name: str = Field(min_length=3, max_length=180)
    preset_type: str = Field(default="custom", pattern="^(light|moderate|heavy|extreme|custom)$")
    rainfall_intensity_mm_hr: float = Field(ge=0.0, le=300.0)
    duration_minutes: int = Field(ge=5, le=1440)
    simulation_duration_minutes: int = Field(default=180, ge=30, le=1440)
    scenario_start_time: datetime | None = None
    target_ward_id: uuid.UUID | None = None
    initial_soil_moisture_pct: float = Field(default=60.0, ge=0.0, le=100.0)
    drain_blockage_factor: float = Field(default=0.25, ge=0.0, le=1.0)
    assumptions: list[str] = Field(default_factory=list)


class ScenarioRunRequest(BaseModel):
    engine_code: str = Field(default="fg_demo_scenario_v5")


def _serialize_scenario(s: SimulationScenario, latest_res: SimulationResult | None = None) -> dict:
    return {
        "id": str(s.id),
        "code": s.code,
        "name": s.name,
        "preset_type": s.preset_type,
        "rainfall_intensity_mm_hr": s.rainfall_intensity_mm_hr,
        "duration_minutes": s.duration_minutes,
        "total_rainfall_mm": s.total_rainfall_mm,
        "scenario_start_time": s.scenario_start_time.isoformat(),
        "simulation_duration_minutes": s.simulation_duration_minutes,
        "target_ward_id": str(s.target_ward_id) if s.target_ward_id else None,
        "geographic_area": s.geographic_area_json,
        "initial_conditions": s.initial_conditions_json,
        "assumptions": s.assumptions_json,
        "created_by_name": s.created_by_name,
        "created_at": s.created_at.isoformat(),
        "latest_result": _serialize_result(latest_res) if latest_res else None,
    }


def _serialize_result(r: SimulationResult) -> dict:
    return {
        "id": str(r.id),
        "scenario_id": str(r.scenario_id),
        "job_id": str(r.job_id),
        "version_number": r.version_number,
        "engine_name": r.engine_name,
        "model_version": r.model_version,
        "validation_status": r.validation_status,
        "spatial_resolution": r.spatial_resolution,
        "accumulated_zones": r.accumulated_zones_json,
        "timeline_frames": r.timeline_frames_json,
        "summary_metrics": r.summary_metrics_json,
        "uncertainty_metadata": r.uncertainty_metadata_json,
        "limitations": r.limitations_json,
        "computed_at": r.computed_at.isoformat(),
    }


@router.get("/engines")
def list_simulation_engines(db: Session = Depends(get_db)):
    ensure_simulation_registry_seeded(db)
    rows = db.scalars(select(SimulationModelRegistry)).all()
    return [
        {
            "engine_code": r.engine_code,
            "name": r.name,
            "provider": r.provider,
            "licence": r.licence,
            "engine_type": r.engine_type,
            "validation_status": r.validation_status,
            "requirements": r.requirements_json,
            "limitations": r.limitations_json,
            "deployment_status": r.deployment_status,
        }
        for r in rows
    ]


@router.post("/scenarios", status_code=status.HTTP_201_CREATED)
def create_simulation_scenario(
    payload: ScenarioCreateRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    existing_codes = db.scalars(select(SimulationScenario.code)).all()
    max_cus = 99
    for c in existing_codes:
        if str(c).startswith("SCN-CUS-"):
            tail = str(c).rsplit("-", 1)[-1]
            if tail.isdigit():
                max_cus = max(max_cus, int(tail))
    total_mm = round(payload.rainfall_intensity_mm_hr * (payload.duration_minutes / 60.0), 2)
    assumptions = payload.assumptions or [
        f"{payload.rainfall_intensity_mm_hr} mm/hr over {payload.duration_minutes} min ({total_mm} mm scenario total)",
        f"Initial soil saturation {payload.initial_soil_moisture_pct}%; drain blockage proxy {payload.drain_blockage_factor}",
        "NON-VALIDATED illustrative scenario — NOT a calibrated hydraulic flood prediction.",
    ]
    sc = SimulationScenario(
        code=f"SCN-CUS-{max_cus + 1}",
        name=payload.name.strip(),
        preset_type=payload.preset_type,
        rainfall_intensity_mm_hr=payload.rainfall_intensity_mm_hr,
        duration_minutes=payload.duration_minutes,
        total_rainfall_mm=total_mm,
        scenario_start_time=payload.scenario_start_time or datetime.now(timezone.utc),
        simulation_duration_minutes=payload.simulation_duration_minutes,
        target_ward_id=payload.target_ward_id,
        geographic_area_json={"scope": "Selected Ward" if payload.target_ward_id else "All Demo Bengaluru Wards"},
        initial_conditions_json={
            "initial_soil_moisture_pct": payload.initial_soil_moisture_pct,
            "drain_blockage_factor": payload.drain_blockage_factor,
        },
        assumptions_json=assumptions,
        created_by_name=operator.full_name,
    )
    db.add(sc)
    db.add(
        AuditLog(
            actor_user_id=operator.id,
            actor_name=operator.full_name,
            actor_role=operator.role.value,
            action="SIMULATION_SCENARIO_CREATED",
            target_id=sc.code,
            details=f"Created scenario '{sc.name}' ({sc.rainfall_intensity_mm_hr} mm/hr, {sc.duration_minutes}m, total {total_mm} mm)",
        )
    )
    db.commit()
    db.refresh(sc)
    return _serialize_scenario(sc)


@router.get("/scenarios")
def list_simulation_scenarios(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(SimulationScenario).order_by(SimulationScenario.created_at.asc()).limit(limit).offset(offset)
    ).all()
    if not rows:
        return []
    sc_ids = [sc.id for sc in rows]
    latest_by_sc: dict[uuid.UUID, SimulationResult] = {}
    for res in db.scalars(
        select(SimulationResult)
        .where(SimulationResult.scenario_id.in_(sc_ids))
        .order_by(SimulationResult.scenario_id, desc(SimulationResult.version_number))
    ).all():
        latest_by_sc.setdefault(res.scenario_id, res)
    return [_serialize_scenario(sc, latest_by_sc.get(sc.id)) for sc in rows]


@router.get("/scenarios/{scenario_id}")
def get_simulation_scenario(scenario_id: uuid.UUID, db: Session = Depends(get_db)):
    sc = db.get(SimulationScenario, scenario_id)
    if not sc:
        raise HTTPException(status_code=404, detail="Simulation scenario not found.")
    results = db.scalars(
        select(SimulationResult)
        .where(SimulationResult.scenario_id == sc.id)
        .order_by(desc(SimulationResult.version_number))
    ).all()
    return {
        **_serialize_scenario(sc, results[0] if results else None),
        "version_history": [_serialize_result(r) for r in results],
    }


@router.post("/scenarios/{scenario_id}/run", status_code=status.HTTP_202_ACCEPTED)
def run_simulation_scenario(
    scenario_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    payload: ScenarioRunRequest = ScenarioRunRequest(),
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    sc = db.get(SimulationScenario, scenario_id)
    if not sc:
        raise HTTPException(status_code=404, detail="Simulation scenario not found.")

    job = SimulationJob(
        scenario_id=sc.id,
        engine_code=payload.engine_code,
        status="queued",
        triggered_by_name=operator.full_name,
    )
    db.add(job)
    db.add(
        AuditLog(
            actor_user_id=operator.id,
            actor_name=operator.full_name,
            actor_role=operator.role.value,
            action="SIMULATION_RUN_QUEUED",
            target_id=sc.code,
            details=f"Queued background simulation using '{payload.engine_code}'",
        )
    )
    db.commit()
    db.refresh(job)

    background_tasks.add_task(execute_simulation_job_background, job.id)
    return {
        "job_id": str(job.id),
        "scenario_id": str(sc.id),
        "engine_code": job.engine_code,
        "status": job.status,
        "started_at": job.started_at.isoformat(),
    }


@router.post("/jobs/{job_id}/cancel")
def cancel_simulation_job(
    job_id: uuid.UUID,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    job = db.get(SimulationJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Simulation job not found.")
    if job.status in {"completed", "failed"}:
        return {"job_id": str(job.id), "status": job.status, "message": "Job already finalized."}
    job.status = "cancelled"
    job.completed_at = datetime.now(timezone.utc)
    db.add(
        AuditLog(
            actor_user_id=operator.id,
            actor_name=operator.full_name,
            actor_role=operator.role.value,
            action="SIMULATION_JOB_CANCELLED",
            target_id=str(job.id),
            details="Cancelled simulation job by operator request.",
        )
    )
    db.commit()
    return {"job_id": str(job.id), "status": job.status}


@router.get("/jobs/{job_id}")
def get_simulation_job(
    job_id: uuid.UUID,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    job = db.get(SimulationJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Simulation job not found.")
    is_authority = bool(user and user.role in {UserRole.OPERATOR, UserRole.ADMIN, UserRole.RESPONDER})
    return {
        "job_id": str(job.id),
        "scenario_id": str(job.scenario_id),
        "engine_code": job.engine_code,
        "status": job.status,
        "triggered_by_name": job.triggered_by_name if is_authority else None,
        "latency_ms": job.latency_ms,
        "error_message": job.error_message if is_authority else ("Simulation failed." if job.error_message else None),
        "started_at": job.started_at.isoformat(),
        "completed_at": job.completed_at.isoformat() if job.completed_at else None,
    }


@router.get("/jobs/{job_id}/results")
def get_simulation_job_results(
    job_id: uuid.UUID,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    job = db.get(SimulationJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Simulation job not found.")
    res = db.scalar(select(SimulationResult).where(SimulationResult.job_id == job.id))
    inputs = db.scalars(select(SimulationInput).where(SimulationInput.job_id == job.id)).all()
    roads = db.scalars(select(RoadImpactAssessment).where(RoadImpactAssessment.job_id == job.id)).all()
    facs = db.scalars(select(InfrastructureExposure).where(InfrastructureExposure.job_id == job.id)).all()

    is_authority = bool(user and user.role in {UserRole.OPERATOR, UserRole.ADMIN, UserRole.RESPONDER})
    visible_facs = [f for f in facs if is_authority or not f.is_restricted_detail]

    return {
        "job_status": job.status,
        "error_message": job.error_message if is_authority else ("Simulation failed." if job.error_message else None),
        "result": _serialize_result(res) if res else None,
        "inputs_provenance": [
            {
                "input_type": i.input_type,
                "dataset_key": i.dataset_key,
                "dataset_version": i.dataset_version,
                "licence": i.licence,
                "crs": i.crs,
                "spatial_resolution": i.spatial_resolution,
                "availability_status": i.availability_status,
            }
            for i in inputs
        ],
        "road_impacts": [
            {
                "id": str(r.id),
                "road_name": r.road_name,
                "impact_classification": r.impact_classification,
                "distance_meters": r.distance_meters,
                "data_source": r.data_source,
                "advisory_note": r.advisory_note,
            }
            for r in roads
        ],
        "infrastructure_exposure": [
            {
                "id": str(f.id),
                "facility_name": f.facility_name,
                "facility_type": f.facility_type,
                "distance_meters": f.distance_meters,
                "intersects_scenario_zone": f.intersects_scenario_zone,
                "assessment_confidence": f.assessment_confidence,
                "data_source": f.data_source,
                "last_updated": f.last_updated.isoformat(),
            }
            for f in visible_facs
        ],
    }


@router.get("/layers/{scenario_id}")
def get_simulation_layers(scenario_id: uuid.UUID, db: Session = Depends(get_db)):
    layers = db.scalars(
        select(SimulationLayer)
        .where(SimulationLayer.scenario_id == scenario_id)
        .order_by(desc(SimulationLayer.created_at))
        .limit(5)
    ).all()
    return [
        {
            "id": str(l.id),
            "layer_name": l.layer_name,
            "layer_type": l.layer_type,
            "geojson": l.geojson_payload,
            "provenance": l.provenance_json,
            "created_at": l.created_at.isoformat(),
        }
        for l in layers
    ]


@router.get("/compare")
def compare_scenarios(
    scenario_ids: str = Query(..., description="Comma-separated scenario UUIDs (minimum 2)"),
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Side-effect-free HTTP GET scenario delta comparison (never writes DB on GET)."""
    parts = [p.strip() for p in scenario_ids.split(",") if p.strip()]
    try:
        uuids = [uuid.UUID(p) for p in parts]
        return compare_scenarios_service(
            db,
            scenario_ids=uuids,
            actor_name=user.full_name if user else "Anonymous",
            persist=False,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/compare", status_code=status.HTTP_201_CREATED)
def save_scenario_comparison(
    scenario_ids: str = Query(..., description="Comma-separated scenario UUIDs (minimum 2)"),
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    parts = [p.strip() for p in scenario_ids.split(",") if p.strip()]
    try:
        uuids = [uuid.UUID(p) for p in parts]
        return compare_scenarios_service(
            db,
            scenario_ids=uuids,
            actor_name=operator.full_name,
            persist=True,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
