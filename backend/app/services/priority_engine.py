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

# Normalized missing-signal uncertainty floor: missing datasets broaden uncertainty upward rather than zeroing risk
MISSING_SIGNAL_CONSERVATIVE_SPREAD: dict[str, tuple[int, int]] = {
    "population_exposure_dataset": (-4, 14),
    "external_rainfall_gauge": (-3, 12),
    "critical_infrastructure_gis": (-3, 10),
    "visual_media_evidence": (-2, 8),
    "road_network_dataset": (-2, 10),
}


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
    phase11_v2: dict[str, Any] | None = None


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


def compute_fpi_v2(
    *,
    life_safety_severity: float,
    potential_exposure: float,
    flood_intensity: float,
    critical_infra_impact: float,
    evidence_confidence: float,
    credible_immediate_danger: bool = False,
    weights: dict[str, float] | None = None,
    missing_signals: list[str] | None = None,
    report_age_minutes: float = 0.0,
    is_acknowledged: bool = False,
    ruleset_version: str = "FPI-Ruleset-v3.1-research",
) -> dict[str, Any]:
    """
    Phase 11 Advanced Priority Engine (v3.1-research):
    - Keeps Severity, Exposure, Confidence, Completeness, Freshness & Priority strictly distinct.
    - Never treats missing data as zero risk: outputs explicit conservative bounds [interval_low, interval_high].
    - Applies bounded temporal SLA escalation when unacknowledged urgent hazards age without response.
    - Retains shadow comparison against baseline Phase 2/3 v3.0 FPI score.
    """
    baseline = compute_fpi_deterministic(
        life_safety_severity=life_safety_severity,
        potential_exposure=potential_exposure,
        flood_intensity=flood_intensity,
        critical_infra_impact=critical_infra_impact,
        evidence_confidence=evidence_confidence,
        credible_immediate_danger=credible_immediate_danger,
        weights=weights,
    )

    missing = list(dict.fromkeys(missing_signals or []))
    available_count = max(1, 5 - len(missing))
    data_completeness = round(available_count / 5.0, 2)

    # Bounded temporal freshness & life-safety SLA escalation
    freshness_adjustment = 0
    freshness_state = "fresh"
    if not is_acknowledged and (baseline.life_safety_severity_score >= 70 or credible_immediate_danger):
        if report_age_minutes >= 45:
            freshness_adjustment = 6
            freshness_state = "sla_escalated_unacknowledged"
        elif report_age_minutes >= 20:
            freshness_adjustment = 3
            freshness_state = "aging_unacknowledged"
    elif report_age_minutes >= 240 and baseline.life_safety_severity_score < 55:
        freshness_adjustment = -4
        freshness_state = "stale_low_severity_decay"

    # Missing exposure / infra floors: prevent unmeasured corridors from collapsing below conservative floor
    completeness_floor_boost = 2 if len(missing) >= 2 and baseline.life_safety_severity_score >= 60 else 0
    v2_score = max(5, min(99, baseline.fpi_score + freshness_adjustment + completeness_floor_boost))
    if credible_immediate_danger and v2_score < 86:
        v2_score = 86

    # Asymmetric uncertainty interval (broadens upward conservatively when datasets are unavailable)
    low_delta = 3
    high_delta = 4
    for sig in missing:
        d_low, d_high = MISSING_SIGNAL_CONSERVATIVE_SPREAD.get(sig, (-3, 10))
        low_delta += abs(d_low)
        high_delta += d_high

    interval_low = max(1, v2_score - min(18, low_delta))
    interval_high = min(99, v2_score + min(24, high_delta))

    if v2_score >= 80:
        v2_band = "P1-Immediate"
    elif v2_score >= 62:
        v2_band = "P2-Urgent"
    elif v2_score >= 42:
        v2_band = "P3-Scheduled"
    else:
        v2_band = "P4-Monitor"

    low_confidence_escalated = bool(
        (baseline.evidence_confidence_score < 50 and (baseline.life_safety_severity_score >= 75 or credible_immediate_danger))
    )

    return {
        "ruleset_version": ruleset_version,
        "baseline_v3_result": baseline,
        "fpi_score": v2_score,
        "rank_band": v2_band,
        "fpi_interval_low": interval_low,
        "fpi_interval_high": interval_high,
        "data_completeness_score": data_completeness,
        "missing_signals": missing,
        "freshness_adjustment": freshness_adjustment,
        "freshness_state": freshness_state,
        "completeness_floor_boost": completeness_floor_boost,
        "low_confidence_human_review_required": low_confidence_escalated or len(missing) >= 2,
        "comparison_vs_v3": {
            "baseline_v3_score": baseline.fpi_score,
            "baseline_v3_band": baseline.rank_band,
            "v2_score": v2_score,
            "v2_band": v2_band,
            "score_delta": v2_score - baseline.fpi_score,
            "band_changed": v2_band != baseline.rank_band,
        },
        "explanation": (
            f"[{ruleset_version}] Advisory FPI {v2_score}/100 ({v2_band}), uncertainty band [{interval_low}–{interval_high}], "
            f"completeness {int(data_completeness * 100)}%, delta vs v3.0: {v2_score - baseline.fpi_score:+d}. "
            f"{baseline.weights_disclaimer}"
        ),
    }
