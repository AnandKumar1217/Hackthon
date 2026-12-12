"""
Post-Release Improvement Sprint ORM Models:
- evidence_authenticity_assessments
- visual_severity_assessments
- crowd_corroboration_records
- external_channel_messages
- location_resolution_records
- rainfall_context_observations
- offline_submission_metadata
- route_condition_assessments
"""
from datetime import datetime, timezone
from typing import Any
import uuid

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class EvidenceAuthenticityAssessment(Base):
    __tablename__ = "evidence_authenticity_assessments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False, index=True
    )
    media_asset_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("media_assets.id", ondelete="SET NULL"), nullable=True
    )
    version_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    capture_source: Mapped[str] = mapped_column(String(32), default="unknown", nullable=False)
    timestamp_delta_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)
    gps_accuracy_meters: Mapped[float | None] = mapped_column(Float, nullable=True)
    duplicate_media_match_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    perceptual_similarity: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    indicators_json: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    explanations_json: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    operator_decision: Mapped[str] = mapped_column(String(32), default="pending_review", nullable=False)
    reviewed_by_name: Mapped[str | None] = mapped_column(String(140), nullable=True)
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class VisualSeverityAssessment(Base):
    __tablename__ = "visual_severity_assessments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    report_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="SET NULL"), nullable=True
    )
    version_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    scene_classification: Mapped[str] = mapped_column(String(64), nullable=False)
    severity_indicator: Mapped[str] = mapped_column(String(64), nullable=False)
    reference_objects_json: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    occlusion_evidence_json: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    condition_flags_json: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    image_quality_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    uncertainty_note: Mapped[str] = mapped_column(Text, nullable=False)
    human_review_recommended: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    model_version: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class CrowdCorroborationRecord(Base):
    __tablename__ = "crowd_corroboration_records"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    corroboration_level: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    linked_report_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    unique_reporter_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    unique_media_digest_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    suspicious_repeat_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    confidence_boost: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    spatial_window_meters: Mapped[float] = mapped_column(Float, default=250.0, nullable=False)
    time_window_minutes: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    notes_json: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    evaluated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ExternalChannelMessage(Base):
    __tablename__ = "external_channel_messages"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    channel_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)  # whatsapp | telegram
    provider_message_id: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    sender_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    consent_confirmed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    processing_status: Mapped[str] = mapped_column(String(32), nullable=False)
    linked_report_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="SET NULL"), nullable=True
    )
    payload_sanitized_json: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    message_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class LocationResolutionRecord(Base):
    __tablename__ = "location_resolution_records"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False, index=True
    )
    raw_latitude: Mapped[float] = mapped_column(Float, nullable=False)
    raw_longitude: Mapped[float] = mapped_column(Float, nullable=False)
    gps_accuracy_meters: Mapped[float | None] = mapped_column(Float, nullable=True)
    resolution_status: Mapped[str] = mapped_column(String(48), nullable=False)
    selected_road_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    snapped_latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    snapped_longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    ambiguity_flags_json: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    candidates_json: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    algorithm_version: Mapped[str] = mapped_column(String(48), default="RoadSnap-v1.0", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class RainfallContextObservation(Base):
    __tablename__ = "rainfall_context_observations"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    provider_code: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    location_name: Mapped[str] = mapped_column(String(140), nullable=False)
    rainfall_mm_hr: Mapped[float] = mapped_column(Float, nullable=False)
    observation_kind: Mapped[str] = mapped_column(String(24), nullable=False)  # observed | forecast | demo_only
    freshness_status: Mapped[str] = mapped_column(String(24), nullable=False)  # FRESH | STALE | UNAVAILABLE | DEMO_ONLY
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    meta_json: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)


class OfflineSubmissionMetadata(Base):
    __tablename__ = "offline_submission_metadata"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False, index=True
    )
    local_queue_id: Mapped[str] = mapped_column(String(96), nullable=False)
    client_captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    delay_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    is_delayed_evidence: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    user_reconfirmed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    compression_stats_json: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)


class RouteConditionAssessment(Base):
    __tablename__ = "route_condition_assessments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    corridor_name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    ward_name: Mapped[str] = mapped_column(String(120), nullable=False)
    condition_status: Mapped[str] = mapped_column(String(48), nullable=False)
    epistemic_label: Mapped[str] = mapped_column(String(48), nullable=False)
    linked_incident_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    freshness_minutes: Mapped[float | None] = mapped_column(Float, nullable=True)
    advisory_message: Mapped[str] = mapped_column(Text, nullable=False)
    assessed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
