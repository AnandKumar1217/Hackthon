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
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CitizenReport(Base):
    __tablename__ = "citizen_reports"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reference_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    reporter_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    reporter_display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(220), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    ward_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("wards.id", ondelete="SET NULL"), nullable=True, index=True
    )
    address_label: Mapped[str] = mapped_column(String(240), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    location_accuracy_meters: Mapped[float | None] = mapped_column(Float, nullable=True)
    location_source: Mapped[str] = mapped_column(String(24), default="manual", nullable=False)
    map_x: Mapped[float] = mapped_column(Float, nullable=False)
    map_y: Mapped[float] = mapped_column(Float, nullable=False)
    voice_transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    consent_given: Mapped[bool] = mapped_column(Boolean, nullable=False)
    submission_source: Mapped[str] = mapped_column(String(32), default="citizen_app", nullable=False)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    client_captured_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_delayed_offline_submission: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    snapped_road_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    snapping_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    snapping_status: Mapped[str | None] = mapped_column(String(48), nullable=True)
    report_status: Mapped[str] = mapped_column(String(32), default="REPORTED", nullable=False, index=True)
    reported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    media_assets: Mapped[list["MediaAsset"]] = relationship(
        back_populates="report", cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint("latitude >= -90 AND latitude <= 90", name="ck_report_lat_range"),
        CheckConstraint("longitude >= -180 AND longitude <= 180", name="ck_report_lng_range"),
        Index("ix_citizen_reports_lat_lng", "latitude", "longitude"),
    )


class MediaAsset(Base):
    __tablename__ = "media_assets"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False, index=True
    )
    uploaded_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    media_type: Mapped[str] = mapped_column(String(32), default="photo", nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    byte_size: Mapped[int] = mapped_column(Integer, nullable=False)
    storage_backend: Mapped[str] = mapped_column(String(24), default="local", nullable=False)
    storage_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    inline_data_uri: Mapped[str | None] = mapped_column(Text, nullable=True)
    caption: Mapped[str] = mapped_column(String(240), default="Citizen evidence", nullable=False)
    is_simulated_asset: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    exif_stripped: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    evidence_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    anonymized_storage_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    capture_source: Mapped[str] = mapped_column(String(32), default="unknown", nullable=False)
    client_captured_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    server_received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    dhash_hex: Mapped[str | None] = mapped_column(String(24), nullable=True)
    exif_summary_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    report: Mapped["CitizenReport"] = relationship(back_populates="media_assets")
