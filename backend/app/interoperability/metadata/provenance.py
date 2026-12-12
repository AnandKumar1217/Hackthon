"""Data governance & provenance metadata builder with strict epistemic classification."""
from datetime import datetime, timezone
from typing import Any


ALLOWED_SOURCE_CLASSIFICATIONS: tuple[str, ...] = (
    "official_data",
    "partner_provided",
    "open_licensed",
    "citizen_generated",
    "historical_data",
    "simulated_demo",
)


def validate_provenance_record(
    *,
    source_name: str,
    source_owner: str,
    source_classification: str,
    licence: str,
    original_crs: str,
    source_url: str = "",
    verified_official_authorization: bool = False,
) -> dict[str, Any]:
    cls_norm = (source_classification or "").strip().lower()
    if cls_norm not in ALLOWED_SOURCE_CLASSIFICATIONS:
        raise ValueError(
            f"Invalid source_classification '{source_classification}'. Allowed: {', '.join(ALLOWED_SOURCE_CLASSIFICATIONS)}."
        )
    if cls_norm == "official_data" and not verified_official_authorization:
        raise ValueError(
            "Governance rejection: dataset cannot self-label as 'official_data' without verified institutional authorization."
        )
    if not licence.strip():
        raise ValueError("Provenance violation: 'licence' must be explicitly stated (never assume unrestricted rights).")
    return {
        "source_name": source_name.strip(),
        "source_owner": source_owner.strip(),
        "source_classification": cls_norm,
        "licence": licence.strip(),
        "original_crs": original_crs.strip(),
        "source_url": source_url.strip(),
        "validated_at_utc": datetime.now(timezone.utc).isoformat(),
    }
