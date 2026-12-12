from datetime import datetime
from typing import Any, Literal
import uuid

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class ErrorResponse(BaseModel):
    detail: str
    code: str = "ERROR"


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=2, max_length=160)
    phone: str | None = Field(default=None, max_length=32)
    preferred_language: Literal["en", "kn", "hi", "te"] = "en"
    consent_given: bool = True

    @field_validator("consent_given")
    @classmethod
    def must_consent_register(cls, v: bool) -> bool:
        if not v:
            raise ValueError("Explicit privacy and reporting consent is required.")
        return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=4, max_length=128)


class GuestSessionRequest(BaseModel):
    full_name: str = Field(default="Guest Citizen", min_length=2, max_length=120)
    preferred_language: Literal["en", "kn", "hi", "te"] = "en"


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=16)


class LogoutRequest(BaseModel):
    refresh_token: str | None = None


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    phone: str | None = None
    full_name: str
    role: str
    ward_id: uuid.UUID | None = None
    preferred_language: str
    is_guest: bool
    is_active: bool
    assigned_zones: list[str] = []


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse


class UpdateProfileRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=160)
    phone: str | None = Field(default=None, max_length=32)
    ward_id: uuid.UUID | None = None
    preferred_language: Literal["en", "kn", "hi", "te"] | None = None


class AdminUpdateUserRequest(BaseModel):
    role: Literal["CITIZEN", "RESPONDER", "OPERATOR", "ADMIN"] | None = None
    is_active: bool | None = None
    assigned_zones: list[str] | None = None


class ReportCreateRequest(BaseModel):
    category: Literal[
        "road_waterlogging",
        "drain_overflow",
        "underpass_submersion",
        "basement_flooding",
        "lake_swd_breach",
        "tree_fall_flooding",
    ]
    title: str = Field(min_length=5, max_length=220)
    description: str = Field(min_length=10, max_length=4000)
    ward_id: uuid.UUID | None = None
    ward_code: str | None = None
    address_label: str = Field(min_length=3, max_length=240)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    location_accuracy_meters: float | None = Field(default=None, ge=0.0, le=10000.0)
    location_source: Literal["gps", "manual"] = "manual"
    map_x: float = Field(default=550.0, ge=0.0, le=1000.0)
    map_y: float = Field(default=615.0, ge=0.0, le=1000.0)
    voice_transcript: str | None = Field(default=None, max_length=2000)
    inline_photo_data_uri: str | None = None
    photo_caption: str | None = Field(default=None, max_length=240)
    estimated_severity_hint: Literal["critical", "high", "medium", "low"] | None = None
    consent_given: bool
    submission_source: str = Field(default="citizen_app", max_length=32)
    idempotency_key: str | None = Field(default=None, max_length=128)
    capture_source: Literal["live_camera", "gallery_import", "messaging_attachment", "no_media", "simulated"] = "no_media"
    client_captured_at: datetime | None = None
    is_delayed_offline_submission: bool = False
    local_queue_id: str | None = Field(default=None, max_length=128)
    user_reconfirmed: bool = False
    original_kb: float | None = Field(default=None, ge=0.0, le=50000.0)
    compressed_kb: float | None = Field(default=None, ge=0.0, le=50000.0)
    cluster_proximal: bool = False

    @field_validator("consent_given")
    @classmethod
    def must_consent(cls, v: bool) -> bool:
        if not v:
            raise ValueError("Explicit reporting consent is required.")
        return v


class ReportUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=5, max_length=220)
    description: str | None = Field(default=None, min_length=10, max_length=4000)
    address_label: str | None = Field(default=None, min_length=3, max_length=240)


class IncidentCreateRequest(BaseModel):
    title: str = Field(min_length=5, max_length=220)
    summary: str = Field(min_length=10, max_length=4000)
    category: str = Field(min_length=3, max_length=64)
    severity: Literal["critical", "high", "medium", "low"] = "high"
    ward_id: uuid.UUID
    address_label: str = Field(min_length=3, max_length=240)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    map_x: float = Field(default=550.0, ge=0.0, le=1000.0)
    map_y: float = Field(default=615.0, ge=0.0, le=1000.0)


class IncidentPatchRequest(BaseModel):
    status: str | None = None
    severity: Literal["critical", "high", "medium", "low"] | None = None
    recommended_department_code: str | None = None
    note: str | None = None


class IncidentReviewRequest(BaseModel):
    decision: Literal["verify", "reject", "under_review"]
    reason: str | None = None
    severity_override: Literal["critical", "high", "medium", "low"] | None = None


class IncidentMergeRequest(BaseModel):
    duplicate_incident_id: uuid.UUID


class IncidentSplitRequest(BaseModel):
    report_id: uuid.UUID


class IncidentAssignRequest(BaseModel):
    team_id: uuid.UUID
    notes: str | None = None
    eta_minutes: int = Field(default=15, ge=1, le=360)


class IncidentEventCreateRequest(BaseModel):
    event_type: str = Field(default="note_added", max_length=48)
    title: str = Field(default="Authority Operations Note", min_length=2, max_length=200)
    description: str = Field(min_length=2, max_length=2000)
    is_public_to_citizen: bool = True


class ReasonRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=2000)


class ComplaintPrepareRequest(BaseModel):
    incident_id: uuid.UUID
    department_code: str = Field(min_length=2, max_length=40)
    gateway_name: str = Field(default="BBMP Sahaaya (Not Connected)", max_length=120)
    title: str = Field(min_length=5, max_length=220)
    summary: str = Field(min_length=10, max_length=4000)


class ComplaintSubmitRequest(BaseModel):
    external_reference_id: str | None = Field(default=None, max_length=64)
    assisted_notes: str | None = Field(default=None, max_length=1000)


class PriorityEvaluateRequest(BaseModel):
    life_safety_severity: float = Field(ge=0, le=100)
    potential_exposure: float = Field(ge=0, le=100)
    flood_intensity: float = Field(ge=0, le=100)
    critical_infra_impact: float = Field(ge=0, le=100)
    evidence_confidence: float = Field(ge=0, le=100)
    credible_immediate_danger: bool = False


class PaginatedMeta(BaseModel):
    total: int
    limit: int
    offset: int


class HealthResponse(BaseModel):
    status: str
    service: str
    database: dict[str, Any]
    timestamp: datetime


class EvidenceReviewRequest(BaseModel):
    decision: Literal["accepted", "more_evidence_requested", "marked_suspicious"]
    note: str | None = Field(default=None, max_length=1000)


class LocationResolveRequest(BaseModel):
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    gps_accuracy_meters: float | None = Field(default=None, ge=0.0, le=5000.0)
    report_id: uuid.UUID | None = None
    confirmed_road_name: str | None = Field(default=None, max_length=240)

