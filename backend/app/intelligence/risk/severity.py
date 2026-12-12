import re
from typing import Any

LIFE_SAFETY_KEYWORDS = [
    "trapped", "stranded", "submerged car", "ambulance", "hospital", "electric",
    "live wire", "electrocution", "swept", "rescue", "child", "elderly", "basement flood",
]


def assess_flood_severity(
    *,
    category: str,
    title: str,
    description: str,
    linked_report_count: int,
    verified_evidence_count: int,
    classifier_result: dict[str, Any],
    quality_result: dict[str, Any],
    authorized_sensor_count: int = 0,
) -> dict[str, Any]:
    """
    Independent severity assessment service.
    Severity levels: LOW, MODERATE, HIGH, CRITICAL, UNKNOWN.
    Separates observed citizen/field evidence from model-generated estimates.
    Triggers emergency review when credible trapped-person / immediate danger is reported,
    regardless of low AI confidence.
    """
    text_blob = f"{title} {description}".lower()
    matched_life_safety = [kw for kw in LIFE_SAFETY_KEYWORDS if re.search(rf"\b{re.escape(kw)}", text_blob)]
    credible_life_safety = len(matched_life_safety) > 0 or category == "underpass_submersion"

    ai_class = classifier_result.get("predicted_class", "uncertain_classification")
    ai_conf = float(classifier_result.get("confidence", 0.0))

    # Observed evidence score (independent of AI vision)
    observed_score = 35
    if category in ("underpass_submersion", "lake_swd_breach"):
        observed_score += 35
    elif category in ("basement_flooding", "drain_overflow"):
        observed_score += 25
    else:
        observed_score += 12

    observed_score += min(20, (linked_report_count - 1) * 8)
    observed_score += min(10, verified_evidence_count * 5)
    if credible_life_safety:
        observed_score = max(observed_score, 88)

    observed_score = min(100, observed_score)

    # Determine severity tier
    if quality_result.get("is_corrupted") and not description.strip():
        severity_level = "UNKNOWN"
    elif credible_life_safety or observed_score >= 82:
        severity_level = "CRITICAL"
    elif observed_score >= 62 or (ai_class in ("road_flooding", "drain_overflow") and ai_conf >= 0.65):
        severity_level = "HIGH"
    elif observed_score >= 42:
        severity_level = "MODERATE"
    elif ai_class == "non_flood_image" and linked_report_count == 1 and ai_conf >= 0.6:
        severity_level = "LOW"
    else:
        severity_level = "MODERATE"

    emergency_override = bool(credible_life_safety)

    return {
        "severity_level": severity_level,
        "legacy_severity": "medium" if severity_level == "MODERATE" else ("medium" if severity_level == "UNKNOWN" else severity_level.lower()),
        "life_safety_score": observed_score,
        "emergency_override": emergency_override,
        "matched_life_safety_signals": matched_life_safety,
        "observed_evidence": {
            "reported_category": category,
            "independent_report_count": linked_report_count,
            "verified_evidence_count": verified_evidence_count,
            "authorized_sensor_observations": authorized_sensor_count,
            "life_safety_keywords_detected": matched_life_safety,
        },
        "model_estimate": {
            "classifier_prediction": ai_class,
            "classifier_confidence": ai_conf,
            "is_advisory_only": True,
        },
        "limitations": [
            "Severity assessment does NOT infer physical flood depth or flow velocity from images.",
            "Authorized live sensor feeds are not connected (0 external observations).",
        ],
    }
