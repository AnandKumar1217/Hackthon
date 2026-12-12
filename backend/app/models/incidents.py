from datetime import datetime, timezone
import uuid

from sqlalchemy import (
    Boolean,
    CheckConstraint,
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
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Incident(Base):
    __tablename__ = "incidents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reference_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(220), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    severity: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), default="REPORTED", nullable=False, index=True)
    ward_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("wards.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    address_label: Mapped[str] = mapped_column(String(240), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    public_latitude: Mapped[float] = mapped_column(Float, nullable=False)
    public_longitude: Mapped[float] = mapped_column(Float, nullable=False)
    map_x: Mapped[float] = mapped_column(Float, nullable=False)
    map_y: Mapped[float] = mapped_column(Float, nullable=False)
    elevation_meters: Mapped[float] = mapped_column(Float, default=890.0, nullable=False)

    recommended_department_code: Mapped[str] = mapped_column(String(40), nullable=False)
    jurisdiction_confidence: Mapped[float] = mapped_column(Float, default=0.75, nullable=False)
    jurisdiction_requires_verification: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False
    )

    fpi_score: Mapped[int] = mapped_column(Integer, default=50, nullable=False, index=True)
    rank_band: Mapped[str] = mapped_column(String(32), default="P3-Scheduled", nullable=False)

    merged_into_incident_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True
    )
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    close_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_demo_data: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    linked_reports: Mapped[list["IncidentReport"]] = relationship(
        back_populates="incident", cascade="all, delete-orphan"
    )
    evidence_items: Mapped[list["IncidentEvidence"]] = relationship(
        back_populates="incident", cascade="all, delete-orphan"
    )
    ai_assessments: Mapped[list["AIAssessment"]] = relationship(
        back_populates="incident", cascade="all, delete-orphan"
    )
    risk_assessments: Mapped[list["RiskAssessment"]] = relationship(
        back_populates="incident", cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint("latitude >= -90 AND latitude <= 90", name="ck_incident_lat_range"),
        CheckConstraint("longitude >= -180 AND longitude <= 180", name="ck_incident_lng_range"),
        Index("ix_incidents_lat_lng", "latitude", "longitude"),
    )


class IncidentReport(Base):
    """Junction preserving original citizen reports even when merged/split."""

    __tablename__ = "incident_reports"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    report_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False, index=True
    )
    linked_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    link_reason: Mapped[str] = mapped_column(String(80), default="initial_submission", nullable=False)
    linked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    incident: Mapped["Incident"] = relationship(back_populates="linked_reports")

    __table_args__ = (UniqueConstraint("incident_id", "report_id", name="uq_incident_report"),)


class IncidentEvidence(Base):
    __tablename__ = "incident_evidence"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    media_asset_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("media_assets.id", ondelete="SET NULL"), nullable=True
    )
    source_report_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="SET NULL"), nullable=True
    )
    evidence_type: Mapped[str] = mapped_column(String(32), default="photo", nullable=False)
    caption: Mapped[str] = mapped_column(String(240), nullable=False)
    transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    added_by_role: Mapped[str] = mapped_column(String(32), default="CITIZEN", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    incident: Mapped["Incident"] = relationship(back_populates="evidence_items")


class AIAssessment(Base):
    """Versioned AI advisory assessments; previous versions are preserved."""

    __tablename__ = "ai_assessments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    vision_model_version: Mapped[str] = mapped_column(String(64), nullable=False)
    detected_depth_cm_estimate: Mapped[int | None] = mapped_column(Integer, nullable=True, default=None)
    depth_uncertainty_cm: Mapped[int | None] = mapped_column(Integer, nullable=True, default=None)
    water_coverage_pct: Mapped[int] = mapped_column(Integer, nullable=False)
    detected_category: Mapped[str] = mapped_column(String(64), nullable=False)
    severity_recommendation: Mapped[str] = mapped_column(String(24), nullable=False)
    confidence_score: Mapped[float] = mapped_column(Float, nullable=False)
    exposure_range_min: Mapped[int] = mapped_column(Integer, nullable=False)
    exposure_range_max: Mapped[int] = mapped_column(Integer, nullable=False)
    critical_assets_nearby: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    duplicate_cluster_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    duplicate_similarity_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    explanation_summary: Mapped[str] = mapped_column(Text, nullable=False)
    is_advisory_only: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    processing_status: Mapped[str] = mapped_column(String(32), default="completed", nullable=False)
    inference_latency_ms: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    quality_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    objects_detected_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    segmentation_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    limitations_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    evidence_provenance_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    evaluated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    incident: Mapped["Incident"] = relationship(back_populates="ai_assessments")


class AIModelRegistry(Base):
    __tablename__ = "ai_model_registry"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    model_name: Mapped[str] = mapped_column(String(120), nullable=False)
    model_version: Mapped[str] = mapped_column(String(48), nullable=False)
    task: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    model_source: Mapped[str] = mapped_column(String(180), nullable=False)
    licence: Mapped[str] = mapped_column(String(80), nullable=False)
    artifact_location: Mapped[str] = mapped_column(String(255), nullable=False)
    input_requirements: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    output_schema: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    evaluation_metrics: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    deployment_status: Mapped[str] = mapped_column(String(48), default="demo_heuristic_active", nullable=False)
    last_updated: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        UniqueConstraint("model_name", "model_version", name="uq_model_name_version"),
    )


class AIPipelineRun(Base):
    __tablename__ = "ai_pipeline_runs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False, index=True
    )
    incident_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True, index=True
    )
    overall_status: Mapped[str] = mapped_column(String(32), default="queued", nullable=False, index=True)
    current_stage: Mapped[str] = mapped_column(String(64), default="report_validation", nullable=False)
    stages_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    retry_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_latency_ms: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class DuplicateSuggestion(Base):
    __tablename__ = "duplicate_suggestions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source_incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    candidate_incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    match_classification: Mapped[str] = mapped_column(String(32), nullable=False)
    similarity_score: Mapped[float] = mapped_column(Float, nullable=False)
    distance_meters: Mapped[float] = mapped_column(Float, nullable=False)
    time_diff_minutes: Mapped[float] = mapped_column(Float, nullable=False)
    image_similarity: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    text_similarity: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    category_match: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    reasons_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    operator_decision: Mapped[str] = mapped_column(String(24), default="pending", nullable=False, index=True)
    reviewed_by_name: Mapped[str | None] = mapped_column(String(140), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    __table_args__ = (
        UniqueConstraint("source_incident_id", "candidate_incident_id", name="uq_dup_pair"),
    )


class RiskAssessment(Base):
    """Deterministic Flood Priority Index assessment history."""

    __tablename__ = "risk_assessments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    life_safety_severity_score: Mapped[int] = mapped_column(Integer, nullable=False)
    potential_exposure_score: Mapped[int] = mapped_column(Integer, nullable=False)
    flood_intensity_score: Mapped[int] = mapped_column(Integer, nullable=False)
    critical_infra_impact_score: Mapped[int] = mapped_column(Integer, nullable=False)
    evidence_confidence_score: Mapped[int] = mapped_column(Integer, nullable=False)
    emergency_override_applied: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    emergency_override_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    fpi_score: Mapped[int] = mapped_column(Integer, nullable=False)
    rank_band: Mapped[str] = mapped_column(String(32), nullable=False)
    weights_used: Mapped[dict] = mapped_column(JSONB, nullable=False)
    weights_disclaimer: Mapped[str] = mapped_column(
        Text,
        default="Unvalidated configurable demonstration weights; operator retains authority.",
        nullable=False,
    )
    factors: Mapped[list] = mapped_column(JSONB, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    incident: Mapped["Incident"] = relationship(back_populates="risk_assessments")


class Assignment(Base):
    __tablename__ = "assignments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    team_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("teams.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    department_code: Mapped[str] = mapped_column(String(40), nullable=False)
    assigned_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    assigned_by_name: Mapped[str] = mapped_column(String(140), nullable=False)
    eta_minutes: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False, index=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    reassigned_from_assignment_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ResponseEvent(Base):
    __tablename__ = "response_events"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    report_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="SET NULL"), nullable=True
    )
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    actor_name: Mapped[str] = mapped_column(String(140), nullable=False)
    actor_role: Mapped[str] = mapped_column(String(64), nullable=False)
    event_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    is_public_to_citizen: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class OfficialComplaint(Base):
    __tablename__ = "official_complaints"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    package_reference: Mapped[str] = mapped_column(String(48), unique=True, nullable=False)
    external_reference_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    gateway_name: Mapped[str] = mapped_column(String(120), nullable=False)
    integration_status: Mapped[str] = mapped_column(String(32), default="NOT_CONNECTED", nullable=False)
    submission_mode: Mapped[str] = mapped_column(String(32), default="ASSISTED_SUBMISSION", nullable=False)
    department_code: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(220), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    payload_snapshot: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    evidence_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="PREPARED", nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    confirmation_evidence_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    failure_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_name: Mapped[str] = mapped_column(String(140), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
