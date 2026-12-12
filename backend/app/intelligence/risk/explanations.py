from typing import Any


def build_priority_explanation(
    *,
    fpi_score: int,
    rank_band: str,
    factors: list[dict[str, Any]],
    emergency_override: bool,
    ruleset_version: str,
) -> dict[str, Any]:
    contributions = [
        {
            "factor": f["label"],
            "raw_score": f["score"],
            "weight": f["weight"],
            "weighted_contribution": round(f["score"] * f["weight"], 2),
            "rationale": f["rationale"],
        }
        for f in factors
    ]
    return {
        "ruleset_version": ruleset_version,
        "fpi_score": fpi_score,
        "rank_band": rank_band,
        "emergency_override_applied": emergency_override,
        "contributions": contributions,
        "disclaimer": (
            "Proposed demonstration weights only (not scientifically validated). "
            "Operators retain final triage and dispatch authority."
        ),
    }
