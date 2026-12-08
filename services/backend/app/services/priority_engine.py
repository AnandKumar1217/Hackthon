from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any


DEFAULT_PHASE2_FPI_WEIGHTS: dict[str, float] = {
    "life_safety_severity": 0.30,
    "potential_exposure": 0.25,
    "flood_intensity": 0.20,
    "critical_infra_impact": 0.15,
    "evidence_confidence": 0.10,
}

WEIGHTS_DISCLAIMER = (
    "Configurable, unvalidated demonstration weights. Operators retain final decision-making authority."
)


@dataclass
class PriorityResult:
    life_safety_severity_score: int
    potential_exposure_score: int
    flood_intensity_score: int
    critical_infra_impact_score: int
    evidence_confidence_score: int
    emergency_override_applied: bool
    emergency_override_reason: str | None
    fpi_score: int
    rank_band: str
    weights_used: dict[str, float]
    weights_disclaimer: str
    factors: list[dict[str, Any]]
    explanation: str
    computed_at: str


def _clamp_score(value: float, name: str) -> int:
    if value < 0 or value > 100:
        raise ValueError(f"Priority factor '{name}' must be between 0 and 100 (got {value}).")
    return int(round(value))


def compute_fpi_deterministic(
    *,
    life_safety_severity: float,
    potential_exposure: float,
    flood_intensity: float,
    critical_infra_impact: float,
    evidence_confidence: float,
    credible_immediate_danger: bool = False,
    weights: dict[str, float] | None = None,
) -> PriorityResult:
    """
    Deterministic Flood Priority Index (FPI) engine:
      FPI = 0.30 * Life Safety Severity
          + 0.25 * Potential Exposure
          + 0.20 * Flood Intensity
          + 0.15 * Critical Infrastructure Impact
          + 0.10 * Evidence Confidence

    Guardrails:
    - Low evidence confidence never suppresses a credible life-safety report.
    - Photos are never treated as definitive proof of water depth or velocity.
    - Emergency override promotes credible immediate danger to P1-Immediate (>= 85).
    """
    w = weights or DEFAULT_PHASE2_FPI_WEIGHTS
    weight_sum = sum(w.values())
    if abs(weight_sum - 1.0) > 0.02:
        raise ValueError(f"FPI weights must sum to 1.0 (got {weight_sum:.3f}).")

    s_safety = _clamp_score(life_safety_severity, "life_safety_severity")
    s_exposure = _clamp_score(potential_exposure, "potential_exposure")
    s_intensity = _clamp_score(flood_intensity, "flood_intensity")
    s_infra = _clamp_score(critical_infra_impact, "critical_infra_impact")
    s_conf = _clamp_score(evidence_confidence, "evidence_confidence")

    raw_fpi = (
        s_safety * w["life_safety_severity"]
        + s_exposure * w["potential_exposure"]
        + s_intensity * w["flood_intensity"]
        + s_infra * w["critical_infra_impact"]
        + s_conf * w["evidence_confidence"]
    )
    fpi = max(5, min(99, int(round(raw_fpi))))

    override_applied = False
    override_reason = None

    # Guardrail: low evidence confidence must not suppress a credible life-safety hazard
    if credible_immediate_danger or (s_safety >= 88 and s_conf < 50):
        floor_score = 86 if credible_immediate_danger else 78
        if fpi < floor_score:
            fpi = floor_score
        override_applied = True
        override_reason = (
            "Emergency life-safety override applied: credible immediate-danger signal preserved "
            "despite partial or unverified evidence confidence."
        )

    if fpi >= 80:
        rank_band = "P1-Immediate"
    elif fpi >= 62:
        rank_band = "P2-Urgent"
    elif fpi >= 42:
        rank_band = "P3-Scheduled"
    else:
        rank_band = "P4-Monitor"

    factors = [
        {
            "label": "Life Safety Severity",
            "weight": w["life_safety_severity"],
            "score": s_safety,
            "rationale": f"Life-safety hazard score {s_safety}/100 (advisory, operator review required).",
        },
        {
            "label": "Potential Exposure",
            "weight": w["potential_exposure"],
            "score": s_exposure,
            "rationale": f"Estimated corridor exposure band score {s_exposure}/100 (range-based, not exact census).",
        },
        {
            "label": "Flood Intensity",
            "weight": w["flood_intensity"],
            "score": s_intensity,
            "rationale": f"Drainage bottleneck & intensity estimate {s_intensity}/100 (photo is not hydraulic proof).",
        },
        {
            "label": "Critical Infrastructure Impact",
            "weight": w["critical_infra_impact"],
            "score": s_infra,
            "rationale": f"Proximity to arterials, underpasses, hospitals or electrical feeders ({s_infra}/100).",
        },
        {
            "label": "Evidence Confidence",
            "weight": w["evidence_confidence"],
            "score": s_conf,
            "rationale": f"Corroboration & advisory confidence {s_conf}/100 (never suppresses life safety).",
        },
    ]

    explanation = (
        f"FPI {fpi}/100 ({rank_band}) computed via configurable demonstration weights "
        f"[0.30 Safety, 0.25 Exposure, 0.20 Intensity, 0.15 Infra, 0.10 Confidence]."
    )
    if override_reason:
        explanation = f"{explanation} {override_reason}"

    return PriorityResult(
        life_safety_severity_score=s_safety,
        potential_exposure_score=s_exposure,
        flood_intensity_score=s_intensity,
        critical_infra_impact_score=s_infra,
        evidence_confidence_score=s_conf,
        emergency_override_applied=override_applied,
        emergency_override_reason=override_reason,
        fpi_score=fpi,
        rank_band=rank_band,
        weights_used=dict(w),
        weights_disclaimer=WEIGHTS_DISCLAIMER,
        factors=factors,
        explanation=explanation,
        computed_at=datetime.now(timezone.utc).isoformat(),
    )
