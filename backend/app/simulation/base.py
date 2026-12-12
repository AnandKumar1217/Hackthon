from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class SimulationEngineMetadata:
    engine_code: str
    name: str
    provider: str
    licence: str
    engine_type: str
    validation_status: str
    requirements: dict[str, Any]
    limitations: list[str]
    deployment_status: str = "active_demo"


@dataclass
class SimulationRunOutput:
    engine_name: str
    model_version: str
    validation_status: str
    spatial_resolution: str
    accumulated_zones: list[dict[str, Any]]
    timeline_frames: list[dict[str, Any]]
    summary_metrics: dict[str, Any]
    uncertainty_metadata: dict[str, Any]
    limitations: list[str]
    layers: list[dict[str, Any]] = field(default_factory=list)


class IFloodSimulationEngine(ABC):
    metadata: SimulationEngineMetadata

    @abstractmethod
    def is_available(self) -> tuple[bool, str | None]:
        """Return (available, reason_if_unavailable)."""

    @abstractmethod
    def run_scenario(
        self,
        *,
        scenario: Any,
        wards: list[Any],
        incidents: list[Any],
        elevation_features: list[Any],
    ) -> SimulationRunOutput:
        """Execute scenario computation deterministically."""
