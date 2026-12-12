from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.simulation.base import IFloodSimulationEngine, SimulationEngineMetadata, SimulationRunOutput


class EPASWMMAdapter(IFloodSimulationEngine):
    """
    Adapter interface for U.S. EPA Storm Water Management Model (EPA SWMM 5 / pyswmm).
    Licence: U.S. Public Domain.
    Requires verified Bengaluru BBMP SWD conduit/junction `.inp` network file + subcatchment
    imperviousness + observed gauge hydrographs for calibration.
    Currently reports UNAVAILABLE because municipal BBMP `.inp` pipe-invert data is disconnected.
    """

    metadata = SimulationEngineMetadata(
        engine_code="epa_swmm5_1d",
        name="U.S. EPA SWMM 5.x Stormwater Network Adapter",
        provider="U.S. Environmental Protection Agency / pyswmm interface",
        licence="Public Domain (U.S. EPA)",
        engine_type="1d_dynamic_wave_drainage_model",
        validation_status="UNAVAILABLE_MISSING_NETWORK_DATA",
        requirements={
            "drainage_inp": "BBMP primary & secondary storm drain conduits/manhole invert elevations (.inp)",
            "runtime": "pyswmm + swmm5 binary library",
            "calibration": "KSNDMC TRG rainfall + SWD water-level sensor hydrographs",
        },
        limitations=[
            "1D conduit hydraulic model only; cannot natively simulate 2D street overland flow without coupling.",
            "UNAVAILABLE: Authoritative BBMP SWD `.inp` geometry and invert elevations are not publicly available.",
        ],
        deployment_status="adapter_ready_unavailable",
    )

    def is_available(self) -> tuple[bool, str | None]:
        settings = get_settings()
        inp_path = Path(settings.GEOSPATIAL_LOCAL_DATA_DIR) / "bbmp_swd_network.inp"
        if not inp_path.exists():
            return (
                False,
                "EPA SWMM unavailable: Authorized Bengaluru SWD drainage network file (bbmp_swd_network.inp) is not connected.",
            )
        try:
            import pyswmm  # noqa: F401
        except ImportError:
            return False, "EPA SWMM unavailable: pyswmm / swmm5 runtime not installed in backend environment."
        return True, None

    def run_scenario(
        self,
        *,
        scenario: Any,
        wards: list[Any],
        incidents: list[Any],
        elevation_features: list[Any],
    ) -> SimulationRunOutput:
        ok, reason = self.is_available()
        raise RuntimeError(reason or "EPA SWMM engine is unavailable.")
