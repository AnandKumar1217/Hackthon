from datetime import datetime, timezone
import uuid

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class SimulationScenario(Base):
    __tablename__ = "simulation_scenarios"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    preset_type: Mapped[str] = mapped_column(
        String(32), default="custom", nullable=False
    )  # light | moderate | heavy | extreme | custom
    rainfall_intensity_mm_hr: Mapped[float] = mapped_column(Float, nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    total_rainfall_mm: Mapped[float] = mapped_column(Float, nullable=False)
    scenario_start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    simulation_duration_minutes: Mapped[int] = mapped_column(Integer, default=180, nullable=False)
    target_ward_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("wards.id", ondelete="SET NULL"), nullable=True
    )
    geographic_area_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    initial_conditions_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    assumptions_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    created_by_name: Mapped[str] = mapped_column(String(140), default="system", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class SimulationJob(Base):
    __tablename__ = "simulation_jobs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    scenario_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False, index=True
    )
    engine_code: Mapped[str] = mapped_column(String(64), default="fg_demo_scenario_v5", nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), default="queued", nullable=False, index=True
    )  # queued | running | completed | failed | cancelled
    triggered_by_name: Mapped[str] = mapped_column(String(140), default="system", nullable=False)
    latency_ms: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class SimulationInput(Base):
    __tablename__ = "simulation_inputs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    input_type: Mapped[str] = mapped_column(String(64), nullable=False)
    dataset_key: Mapped[str] = mapped_column(String(80), nullable=False)
    dataset_version: Mapped[str] = mapped_column(String(120), default="N/A", nullable=False)
    licence: Mapped[str] = mapped_column(String(180), default="N/A", nullable=False)
    crs: Mapped[str] = mapped_column(String(48), default="EPSG:4326", nullable=False)
    spatial_resolution: Mapped[str] = mapped_column(String(120), default="Unknown", nullable=False)
    availability_status: Mapped[str] = mapped_column(String(48), default="AVAILABLE", nullable=False)
    provenance_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class SimulationResult(Base):
    __tablename__ = "simulation_results"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    scenario_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False, index=True
    )
    job_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    engine_name: Mapped[str] = mapped_column(String(140), nullable=False)
    model_version: Mapped[str] = mapped_column(String(64), nullable=False)
    validation_status: Mapped[str] = mapped_column(
        String(64), default="NON_VALIDATED_DEMONSTRATION", nullable=False
    )
    spatial_resolution: Mapped[str] = mapped_column(String(120), default="Ward Corridor / 90m DEM", nullable=False)
    accumulated_zones_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    timeline_frames_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    summary_metrics_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    uncertainty_metadata_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    limitations_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class SimulationLayer(Base):
    __tablename__ = "simulation_layers"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    scenario_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False, index=True
    )
    job_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    layer_name: Mapped[str] = mapped_column(String(140), nullable=False)
    layer_type: Mapped[str] = mapped_column(String(64), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, default=12.9716, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, default=77.5946, nullable=False)
    geojson_payload: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    provenance_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class SimulationModelRegistry(Base):
    __tablename__ = "simulation_model_registry"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    engine_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    provider: Mapped[str] = mapped_column(String(160), nullable=False)
    licence: Mapped[str] = mapped_column(String(140), nullable=False)
    engine_type: Mapped[str] = mapped_column(String(64), nullable=False)
    validation_status: Mapped[str] = mapped_column(String(64), nullable=False)
    requirements_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    limitations_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    deployment_status: Mapped[str] = mapped_column(String(64), default="active_demo", nullable=False)
    last_updated: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ScenarioComparison(Base):
    __tablename__ = "scenario_comparisons"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    scenario_ids_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    comparison_metrics_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    created_by_name: Mapped[str] = mapped_column(String(140), default="system", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class InfrastructureExposure(Base):
    __tablename__ = "infrastructure_exposure"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    scenario_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False, index=True
    )
    facility_id: Mapped[str] = mapped_column(String(120), nullable=False)
    facility_name: Mapped[str] = mapped_column(String(220), nullable=False)
    facility_type: Mapped[str] = mapped_column(String(64), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    distance_meters: Mapped[float] = mapped_column(Float, nullable=False)
    intersects_scenario_zone: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    assessment_confidence: Mapped[float] = mapped_column(Float, default=0.5, nullable=False)
    data_source: Mapped[str] = mapped_column(String(180), nullable=False)
    is_restricted_detail: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_updated: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class RoadImpactAssessment(Base):
    __tablename__ = "road_impact_assessments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    scenario_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False, index=True
    )
    road_feature_id: Mapped[str] = mapped_column(String(120), nullable=False)
    road_name: Mapped[str] = mapped_column(String(220), nullable=False)
    impact_classification: Mapped[str] = mapped_column(
        String(48), nullable=False
    )  # CONFIRMED_CLOSURE | REPORTED_WATERLOGGING | MODELLED_POTENTIAL_IMPACT | UNVERIFIED_CONDITION
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    distance_meters: Mapped[float] = mapped_column(Float, nullable=False)
    data_source: Mapped[str] = mapped_column(String(180), nullable=False)
    advisory_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
