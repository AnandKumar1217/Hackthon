"""
Explicitly separated Mock / Synthetic Interoperability Fixture Adapters (DEMO_ONLY).
Never represents synthetic fixtures as connected government platforms.
"""
from datetime import datetime, timezone
from typing import Any


def get_mock_interoperability_fixtures() -> dict[str, Any]:
    """Return clearly labelled synthetic fixtures for offline/sandbox protocol testing."""
    now = datetime.now(timezone.utc).isoformat()
    return {
        "epistemic_label": "DEMO_ONLY_SYNTHETIC_FIXTURES",
        "warning": (
            "These fixtures are synthetic test payloads for verifying GeoJSON, UTM Zone 43N transforms, "
            "SensorThings v1.1, STAC 1.0.0, and CAP v1.2 — NOT connected KSNDMC, BBMP, or IMD feeds."
        ),
        "generated_at_utc": now,
        "utm43n_sample_feature_collection": {
            "type": "FeatureCollection",
            "crs": {"type": "name", "properties": {"name": "EPSG:32643"}},
            "features": [
                {
                    "type": "Feature",
                    "id": "demo-utm-bellandur-01",
                    "geometry": {"type": "Point", "coordinates": [790500.0, 1430600.0]},
                    "properties": {
                        "name": "Synthetic Bellandur Drain Benchmark (UTM 43N)",
                        "feature_type": "drainage_node",
                        "is_demo_data": True,
                    },
                }
            ],
        },
        "sensorthings_sample_observation": {
            "phenomenonTime": now,
            "result": 18.4,
            "Datastream": {
                "@iot.id": "DEMO-SENSOR-SWD-01",
                "ObservedProperty": {"name": "water_level_cm"},
                "unitOfMeasurement": {"name": "centimetre", "symbol": "cm"},
            },
            "FeatureOfInterest": {
                "name": "Silk Board Culvert Synthetic Node",
                "feature": {"type": "Point", "coordinates": [77.6229, 12.9177]},
            },
        },
        "stac_sample_item": {
            "stac_version": "1.0.0",
            "type": "Feature",
            "id": "DEMO-S1A-BLR-SYNTHETIC",
            "bbox": [77.45, 12.82, 77.78, 13.14],
            "geometry": {
                "type": "Polygon",
                "coordinates": [[[77.45, 12.82], [77.78, 12.82], [77.78, 13.14], [77.45, 13.14], [77.45, 12.82]]],
            },
            "properties": {
                "datetime": now,
                "platform": "Sentinel-1A (Synthetic Test Metadata)",
                "proj:epsg": 32643,
                "gsd": 10.0,
            },
            "assets": {
                "metadata": {"href": "https://example.invalid/demo-stac-item.json", "type": "application/json"}
            },
        },
    }
