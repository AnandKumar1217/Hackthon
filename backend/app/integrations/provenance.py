from datetime import datetime, timezone
from typing import Any


def build_source_provenance(
    *,
    source_id: str,
    provider: str,
    licence: str,
    url: str,
    observation_kind: str,
    attribution: str | None = None,
    crs: str = "EPSG:4326",
) -> dict[str, Any]:
    return {
        "source_id": source_id,
        "provider": provider,
        "licence": licence,
        "source_url": url,
        "observation_kind": observation_kind,
        "attribution": attribution or f"Data source: {provider} ({licence})",
        "crs": crs,
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
    }
