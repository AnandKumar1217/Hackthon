from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any


class ConnectionStatus(str, Enum):
    CONNECTED = "CONNECTED"
    DEGRADED = "DEGRADED"
    NOT_CONNECTED = "NOT_CONNECTED"
    STALE = "STALE"
    ERROR = "ERROR"
    DEMO_ONLY = "DEMO_ONLY"


@dataclass
class AdapterMetadata:
    code: str
    name: str
    provider: str
    category: str
    source_url: str
    api_endpoint: str | None
    licence: str
    access_method: str
    coverage_area: str
    update_frequency: str
    honesty_disclosure: str
    requires_credentials: bool = False
    is_enabled: bool = True
    rate_limit_per_minute: int = 30
    stale_after_minutes: int = 120


@dataclass
class AdapterFetchResult:
    status: ConnectionStatus
    observations: list[dict[str, Any]] = field(default_factory=list)
    geospatial_features: list[dict[str, Any]] = field(default_factory=list)
    dataset_metadata: dict[str, Any] | None = None
    error_message: str | None = None
    freshness_label: str = "Not Synced"
    fetched_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    raw_summary: dict[str, Any] = field(default_factory=dict)


class BaseDataAdapter(ABC):
    metadata: AdapterMetadata

    @abstractmethod
    def is_configured(self) -> tuple[bool, str | None]:
        """Return (configured, reason_if_unconfigured)."""

    @abstractmethod
    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        """Fetch source data and return normalized records with full provenance."""
