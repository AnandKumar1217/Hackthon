import httpx

from app.core.config import get_settings
from app.models import Incident, Ward
from app.services.incident_service import haversine_meters
from app.services.routing_service import AVOID_RADIUS_METERS, build_circle_polygon_ring


def test_build_circle_polygon_ring_approx_150m():
    center_lat, center_lng = 12.9352, 77.6245
    ring = build_circle_polygon_ring(center_lat, center_lng, radius_meters=150.0)
    assert len(ring) >= 13  # 12 sides + closing vertex
    assert ring[0] == ring[-1]
    for lng, lat in ring[:-1]:
        dist = haversine_meters(center_lat, center_lng, lat, lng)
        assert 145.0 <= dist <= 155.0


def test_alternate_route_success_passes_avoid_polygons(client, db_session, monkeypatch):
    ward = db_session.query(Ward).first()
    assert ward is not None

    active_inc = Incident(
        reference_code="INC-TEST-ROUTE-ACTIVE",
        title="Active Flood Corridor",
        summary="Deep waterlogging",
        category="road_waterlogging",
        severity="high",
        status="VERIFIED",
        ward_id=ward.id,
        address_label="Silk Board Loop",
        latitude=12.9177,
        longitude=77.6238,
        public_latitude=12.918,
        public_longitude=77.624,
        map_x=500.0,
        map_y=500.0,
        recommended_department_code="BBMP_ROADS",
    )
    resolved_inc = Incident(
        reference_code="INC-TEST-ROUTE-RESOLVED",
        title="Cleared Flood Spot",
        summary="Drained",
        category="road_waterlogging",
        severity="low",
        status="RESOLVED",
        ward_id=ward.id,
        address_label="Old Madivala",
        latitude=12.9210,
        longitude=77.6190,
        public_latitude=12.921,
        public_longitude=77.619,
        map_x=480.0,
        map_y=480.0,
        recommended_department_code="BBMP_ROADS",
    )
    db_session.add_all([active_inc, resolved_inc])
    db_session.commit()

    captured: dict = {}

    class FakeResponse:
        status_code = 200

        def json(self):
            return {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "properties": {"summary": {"distance": 6420.5, "duration": 910.2}},
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [
                                [77.6105, 12.9485],
                                [77.6380, 12.9560],
                                [77.6525, 12.9685],
                            ],
                        },
                    }
                ],
            }

    class FakeHttpxClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, json=None, headers=None):
            captured["url"] = url
            captured["json"] = json
            captured["headers"] = headers
            return FakeResponse()

    monkeypatch.setenv("OPENROUTESERVICE_API_KEY", "test-ors-key")
    get_settings.cache_clear()
    monkeypatch.setattr("app.services.routing_service.httpx.Client", FakeHttpxClient)

    try:
        res = client.post(
            "/api/v1/routes/alternate",
            json={
                "start_lat": 12.9485,
                "start_lng": 77.6105,
                "dest_lat": 12.9685,
                "dest_lng": 77.6525,
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["route_found"] is True
        assert body["status"] == "ROUTE_FOUND"
        assert body["avoid_radius_meters"] == int(AVOID_RADIUS_METERS)
        assert (
            body["disclaimer"]
            == "Avoids reported flood areas. Check road conditions before travelling."
        )
        assert "safe" not in body["disclaimer"].lower()
        assert captured["url"].endswith("/v2/directions/driving-car/geojson")
        assert captured["headers"]["Authorization"] == "test-ors-key"
        avoid_poly = captured["json"]["options"]["avoid_polygons"]
        assert avoid_poly["type"] == "MultiPolygon"

        zone_codes = {
            feat["properties"]["reference_code"]
            for feat in body["avoid_zones_geojson"]["features"]
        }
        assert "INC-TEST-ROUTE-ACTIVE" in zone_codes
        assert "INC-TEST-ROUTE-RESOLVED" not in zone_codes
        for feat in body["avoid_zones_geojson"]["features"]:
            assert feat["properties"]["label"] == "Danger"
    finally:
        get_settings.cache_clear()


def test_alternate_route_missing_key_never_falls_back(client, monkeypatch):
    monkeypatch.setenv("OPENROUTESERVICE_API_KEY", "")
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "")
    get_settings.cache_clear()
    try:
        res = client.post(
            "/api/v1/routes/alternate",
            json={
                "start_lat": 12.9485,
                "start_lng": 77.6105,
                "dest_lat": 12.9685,
                "dest_lng": 77.6525,
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["route_found"] is False
        assert body["route_geojson"] is None
        assert "do not enter flooded roads" in body["disclaimer"].lower()
        assert "safe" not in body["disclaimer"].lower()
    finally:
        get_settings.cache_clear()


def test_alternate_route_ors_no_route_or_failure_never_falls_back(client, monkeypatch):
    class FailResponse:
        status_code = 404

        def json(self):
            return {"error": {"code": 2009, "message": "Route could not be found"}}

    class FakeFailClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, *args, **kwargs):
            return FailResponse()

    monkeypatch.setenv("OPENROUTESERVICE_API_KEY", "test-ors-key")
    get_settings.cache_clear()
    monkeypatch.setattr("app.services.routing_service.httpx.Client", FakeFailClient)

    try:
        res = client.post(
            "/api/v1/routes/alternate",
            json={
                "start_lat": 12.9485,
                "start_lng": 77.6105,
                "dest_lat": 12.9685,
                "dest_lng": 77.6525,
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["route_found"] is False
        assert body["status"] == "NO_ROUTE_FOUND"
        assert body["route_geojson"] is None
        assert "do not enter flooded roads" in body["disclaimer"].lower()
    finally:
        get_settings.cache_clear()


def test_alternate_route_ors_network_exception_never_falls_back(client, monkeypatch):
    class FakeTimeoutClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, *args, **kwargs):
            raise httpx.ConnectTimeout("Timed out")

    monkeypatch.setenv("OPENROUTESERVICE_API_KEY", "test-ors-key")
    get_settings.cache_clear()
    monkeypatch.setattr("app.services.routing_service.httpx.Client", FakeTimeoutClient)

    try:
        res = client.post(
            "/api/v1/routes/alternate",
            json={
                "start_lat": 12.9485,
                "start_lng": 77.6105,
                "dest_lat": 12.9685,
                "dest_lng": 77.6525,
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["route_found"] is False
        assert body["status"] == "SERVICE_ERROR"
        assert body["route_geojson"] is None
        assert "do not enter flooded roads" in body["disclaimer"].lower()
    finally:
        get_settings.cache_clear()


def test_alternate_route_google_routes_selects_flood_free_alternative(client, db_session, monkeypatch):
    ward = db_session.query(Ward).first()
    assert ward is not None

    active_inc = Incident(
        reference_code="INC-TEST-GOOGLE-BLOCK",
        title="Bellandur Active Flooding",
        summary="Deep water",
        category="road_waterlogging",
        severity="high",
        status="VERIFIED",
        ward_id=ward.id,
        address_label="Bellandur Main",
        latitude=12.9560,
        longitude=77.7050,
        public_latitude=12.956,
        public_longitude=77.705,
        map_x=520.0,
        map_y=520.0,
        recommended_department_code="BBMP_ROADS",
    )
    db_session.add(active_inc)
    db_session.commit()

    class FakeGoogleResponse:
        status_code = 200

        def json(self):
            return {
                "routes": [
                    {
                        "distanceMeters": 3100,
                        "duration": "420s",
                        "polyline": {
                            "geoJsonLinestring": {
                                "type": "LineString",
                                "coordinates": [
                                    [77.6900, 12.9560],
                                    [77.7050, 12.9560],
                                    [77.7200, 12.9560],
                                ],
                            }
                        },
                        "legs": [{"steps": []}],
                    },
                    {
                        "distanceMeters": 4600,
                        "duration": "610s",
                        "polyline": {
                            "geoJsonLinestring": {
                                "type": "LineString",
                                "coordinates": [
                                    [77.6900, 12.9560],
                                    [77.7050, 12.9760],
                                    [77.7200, 12.9560],
                                ],
                            }
                        },
                        "legs": [
                            {
                                "steps": [
                                    {
                                        "distanceMeters": 2300,
                                        "staticDuration": "300s",
                                        "navigationInstruction": {"instructions": "Turn left onto HAL Old Airport Rd"},
                                    }
                                ]
                            }
                        ],
                    },
                ]
            }

    class FakeGoogleClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, *args, **kwargs):
            return FakeGoogleResponse()

    monkeypatch.setenv("OPENROUTESERVICE_API_KEY", "")
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "test-google-key")
    get_settings.cache_clear()
    monkeypatch.setattr("app.services.routing_service.httpx.Client", FakeGoogleClient)

    try:
        res = client.post(
            "/api/v1/routes/alternate",
            json={
                "start_lat": 12.9560,
                "start_lng": 77.6900,
                "dest_lat": 12.9560,
                "dest_lng": 77.7200,
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["route_found"] is True
        assert body["distance_meters"] == 4600.0
        assert body["duration_seconds"] == 610.0
        steps = body["route_geojson"]["features"][0]["properties"]["segments"][0]["steps"]
        assert steps[0]["instruction"] == "Turn left onto HAL Old Airport Rd"
    finally:
        get_settings.cache_clear()


def test_alternate_route_google_routes_intersecting_all_candidates_never_falls_back(client, db_session, monkeypatch):
    ward = db_session.query(Ward).first()
    assert ward is not None

    active_inc = Incident(
        reference_code="INC-TEST-GOOGLE-ALL-BLOCKED",
        title="Forced Block Corridor",
        summary="Flooded",
        category="road_waterlogging",
        severity="high",
        status="VERIFIED",
        ward_id=ward.id,
        address_label="Center Rd",
        latitude=12.9560,
        longitude=77.7050,
        public_latitude=12.956,
        public_longitude=77.705,
        map_x=520.0,
        map_y=520.0,
        recommended_department_code="BBMP_ROADS",
    )
    db_session.add(active_inc)
    db_session.commit()

    class AlwaysIntersectingGoogleResponse:
        status_code = 200

        def json(self):
            return {
                "routes": [
                    {
                        "distanceMeters": 3100,
                        "duration": "420s",
                        "polyline": {
                            "geoJsonLinestring": {
                                "type": "LineString",
                                "coordinates": [
                                    [77.6900, 12.9560],
                                    [77.7050, 12.9560],
                                    [77.7200, 12.9560],
                                ],
                            }
                        },
                        "legs": [{"steps": []}],
                    }
                ]
            }

    class FakeGoogleClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, *args, **kwargs):
            return AlwaysIntersectingGoogleResponse()

    monkeypatch.setenv("OPENROUTESERVICE_API_KEY", "")
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "test-google-key")
    get_settings.cache_clear()
    monkeypatch.setattr("app.services.routing_service.httpx.Client", FakeGoogleClient)

    try:
        res = client.post(
            "/api/v1/routes/alternate",
            json={
                "start_lat": 12.9560,
                "start_lng": 77.6900,
                "dest_lat": 12.9560,
                "dest_lng": 77.7200,
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["route_found"] is False
        assert body["route_geojson"] is None
        assert "do not enter flooded roads" in body["disclaimer"].lower()
        assert len(body.get("blocking_incidents") or []) >= 1
    finally:
        get_settings.cache_clear()


def test_alternate_route_google_cascading_detour_avoids_multiple_incidents(client, db_session, monkeypatch):
    ward = db_session.query(Ward).first()
    assert ward is not None

    inc_a = Incident(
        reference_code="INC-TEST-MULTI-A",
        title="Corridor Hazard A",
        summary="Deep water A",
        category="road_waterlogging",
        severity="high",
        status="VERIFIED",
        ward_id=ward.id,
        address_label="Main Rd A",
        latitude=12.9560,
        longitude=77.7050,
        public_latitude=12.956,
        public_longitude=77.705,
        map_x=520.0,
        map_y=520.0,
        recommended_department_code="BBMP_ROADS",
    )
    inc_b = Incident(
        reference_code="INC-TEST-MULTI-B",
        title="Detour Hazard B",
        summary="Deep water B",
        category="road_waterlogging",
        severity="high",
        status="VERIFIED",
        ward_id=ward.id,
        address_label="Bypass Rd B",
        latitude=12.9618,
        longitude=77.7050,
        public_latitude=12.962,
        public_longitude=77.705,
        map_x=525.0,
        map_y=510.0,
        recommended_department_code="BBMP_ROADS",
    )
    db_session.add_all([inc_a, inc_b])
    db_session.commit()

    calls: list[dict] = []

    class FakeCascadeResponse:
        def __init__(self, coords, dist, dur):
            self.status_code = 200
            self._body = {
                "routes": [
                    {
                        "distanceMeters": dist,
                        "duration": f"{dur}s",
                        "polyline": {"geoJsonLinestring": {"type": "LineString", "coordinates": coords}},
                        "legs": [{"steps": []}],
                    }
                ]
            }

        def json(self):
            return self._body

    class FakeCascadeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, json=None, headers=None):
            calls.append(json or {})
            interms = (json or {}).get("intermediates") or []
            if not interms:
                return FakeCascadeResponse([[77.6900, 12.9560], [77.7050, 12.9560], [77.7200, 12.9560]], 3100, 400)
            if len(interms) == 1:
                return FakeCascadeResponse([[77.6900, 12.9560], [77.7050, 12.9618], [77.7200, 12.9560]], 4200, 520)
            return FakeCascadeResponse([[77.6900, 12.9560], [77.7050, 12.9440], [77.7200, 12.9560]], 5100, 650)

    monkeypatch.setenv("OPENROUTESERVICE_API_KEY", "")
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "test-google-key")
    get_settings.cache_clear()
    monkeypatch.setattr("app.services.routing_service.httpx.Client", FakeCascadeClient)

    try:
        res = client.post(
            "/api/v1/routes/alternate",
            json={
                "start_lat": 12.9560,
                "start_lng": 77.6900,
                "dest_lat": 12.9560,
                "dest_lng": 77.7200,
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["route_found"] is True
        assert body["distance_meters"] == 5100.0
        assert len(calls) >= 3
        skipped_codes = {i["reference_code"] for i in (body.get("corridor_avoided_incidents") or [])}
        assert "INC-TEST-MULTI-A" in skipped_codes
        assert "INC-TEST-MULTI-B" in skipped_codes
    finally:
        get_settings.cache_clear()
