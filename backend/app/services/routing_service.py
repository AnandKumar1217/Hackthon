"""
Flood-avoiding Alternate Route orchestration backed by OpenRouteService (`driving-car`)
with ~150 m `options.avoid_polygons` exclusion rings around active unresolved flood incidents.

Safety guarantees:
- Never claims a route is "safe".
- Returns the exact mandatory caution disclaimer on success:
  "Avoids reported flood areas. Check road conditions before travelling."
- If OpenRouteService fails, is unconfigured, returns no route, or returns geometry
  crossing any active flood polygon, NEVER falls back to routing through flooded roads.
"""
from __future__ import annotations

import math
from typing import Any

import httpx
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import logger
from app.models import Incident
from app.services.incident_service import haversine_meters

ACTIVE_UNRESOLVED_EXCLUDED = ("RESOLVED", "CLOSED", "REJECTED")
AVOID_RADIUS_METERS = 150.0
POLYGON_SIDES = 12
EARTH_RADIUS_METERS = 6_371_000.0

ROUTE_CAUTION_DISCLAIMER = (
    "Avoids reported flood areas. Check road conditions before travelling."
)


def build_circle_polygon_ring(
    lat: float,
    lng: float,
    *,
    radius_meters: float = AVOID_RADIUS_METERS,
    sides: int = POLYGON_SIDES,
) -> list[list[float]]:
    """Build a closed GeoJSON Polygon outer ring ([lng, lat]) around `(lat, lng)`."""
    d_lat = (radius_meters / EARTH_RADIUS_METERS) * (180.0 / math.pi)
    cos_lat = max(math.cos(math.radians(lat)), 1e-6)
    d_lng = d_lat / cos_lat

    ring: list[list[float]] = []
    for idx in range(sides):
        theta = (2.0 * math.pi * idx) / sides
        pt_lng = round(lng + d_lng * math.cos(theta), 6)
        pt_lat = round(lat + d_lat * math.sin(theta), 6)
        ring.append([pt_lng, pt_lat])
    ring.append(ring[0])
    return ring


def _point_to_segment_meters(
    px: float, py: float, ax: float, ay: float, bx: float, by: float
) -> float:
    """Minimum haversine distance (m) between point `(px=lat, py=lng)` and segment `A->B`."""
    abx = bx - ax
    aby = by - ay
    denom = abx * abx + aby * aby
    if denom <= 1e-12:
        return haversine_meters(px, py, ax, ay)
    t = max(0.0, min(1.0, ((px - ax) * abx + (py - ay) * aby) / denom))
    proj_lat = ax + t * abx
    proj_lng = ay + t * aby
    return haversine_meters(px, py, proj_lat, proj_lng)


GOOGLE_ROUTES_COMPUTE_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"


def _parse_google_duration_seconds(duration_str: Any) -> float | None:
    if isinstance(duration_str, (int, float)):
        return float(duration_str)
    if isinstance(duration_str, str) and duration_str.endswith("s"):
        try:
            return float(duration_str[:-1])
        except ValueError:
            return None
    return None


def _google_route_to_geojson(route_obj: dict[str, Any]) -> tuple[dict[str, Any], float | None, float | None] | None:
    poly = (route_obj.get("polyline") or {}).get("geoJsonLinestring") or {}
    coords = poly.get("coordinates")
    if poly.get("type") != "LineString" or not isinstance(coords, list) or len(coords) < 2:
        return None

    distance_m = route_obj.get("distanceMeters")
    duration_s = _parse_google_duration_seconds(route_obj.get("duration"))

    steps_out: list[dict[str, Any]] = []
    for leg in route_obj.get("legs") or []:
        for step in leg.get("steps") or []:
            nav = step.get("navigationInstruction") or {}
            instr = str(nav.get("instructions") or "").strip()
            if not instr:
                continue
            step_dur = _parse_google_duration_seconds(step.get("staticDuration")) or 0.0
            steps_out.append(
                {
                    "instruction": instr,
                    "name": "",
                    "distance": float(step.get("distanceMeters") or 0.0),
                    "duration": step_dur,
                }
            )

    geojson = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "summary": {
                        "distance": float(distance_m) if distance_m is not None else None,
                        "duration": duration_s,
                    },
                    "segments": [{"steps": steps_out}],
                },
                "geometry": {
                    "type": "LineString",
                    "coordinates": coords,
                },
            }
        ],
    }
    return (
        geojson,
        round(float(distance_m), 1) if distance_m is not None else None,
        round(float(duration_s), 1) if duration_s is not None else None,
    )


def _find_intersecting_hits(
    route_geojson: dict[str, Any],
    incidents: list[Incident],
    *,
    clearance_meters: float = AVOID_RADIUS_METERS,
) -> list[tuple[Incident, tuple[float, float, float, float], float]]:
    """Return active incidents within `clearance_meters` of route along with hitting segment & route fraction."""
    best_by_id: dict[Any, tuple[Incident, tuple[float, float, float, float], float, float]] = {}
    features = route_geojson.get("features") or []
    for feat in features:
        geom = feat.get("geometry") or {}
        if geom.get("type") != "LineString":
            continue
        coords = geom.get("coordinates") or []
        seg_total = max(len(coords) - 1, 1)
        for idx in range(len(coords) - 1):
            lng_a, lat_a = coords[idx][:2]
            lng_b, lat_b = coords[idx + 1][:2]
            for inc in incidents:
                d = _point_to_segment_meters(
                    inc.latitude, inc.longitude, lat_a, lng_a, lat_b, lng_b
                )
                if d < clearance_meters:
                    prev = best_by_id.get(inc.id)
                    if prev is None or d < prev[3]:
                        best_by_id[inc.id] = (
                            inc,
                            (lat_a, lng_a, lat_b, lng_b),
                            (idx + 0.5) / seg_total,
                            d,
                        )
    ordered = sorted(best_by_id.values(), key=lambda item: item[2])
    return [(item[0], item[1], item[2]) for item in ordered]


def _find_intersecting_incidents(
    route_geojson: dict[str, Any],
    incidents: list[Incident],
    *,
    clearance_meters: float = AVOID_RADIUS_METERS,
) -> list[Incident]:
    """Return active incidents whose buffer is crossed by any route segment, ordered along route."""
    return [
        item[0]
        for item in _find_intersecting_hits(
            route_geojson, incidents, clearance_meters=clearance_meters
        )
    ]


def _route_intersects_flood_zones(
    route_geojson: dict[str, Any],
    incidents: list[Incident],
    *,
    clearance_meters: float = AVOID_RADIUS_METERS,
) -> bool:
    """Defense-in-depth check rejecting any route segment passing inside active flood buffers."""
    return len(
        _find_intersecting_incidents(route_geojson, incidents, clearance_meters=clearance_meters)
    ) > 0


def _min_distance_to_route_meters(route_geojson: dict[str, Any], inc: Incident) -> float:
    best = float("inf")
    features = route_geojson.get("features") or []
    for feat in features:
        geom = feat.get("geometry") or {}
        if geom.get("type") != "LineString":
            continue
        coords = geom.get("coordinates") or []
        for idx in range(len(coords) - 1):
            lng_a, lat_a = coords[idx][:2]
            lng_b, lat_b = coords[idx + 1][:2]
            d = _point_to_segment_meters(
                inc.latitude, inc.longitude, lat_a, lng_a, lat_b, lng_b
            )
            if d < best:
                best = d
    return best


def _corridor_avoided_summary(
    route_geojson: dict[str, Any],
    incidents: list[Incident],
    start_lat: float,
    start_lng: float,
    dest_lat: float,
    dest_lng: float,
) -> list[dict[str, Any]]:
    """List incidents along/near the Start->Dest corridor that the final route cleared safely."""
    out: list[dict[str, Any]] = []
    for inc in incidents:
        corridor_d = _point_to_segment_meters(
            inc.latitude, inc.longitude, start_lat, start_lng, dest_lat, dest_lng
        )
        route_d = _min_distance_to_route_meters(route_geojson, inc)
        if corridor_d <= 1500.0 or route_d <= 1200.0:
            out.append(
                {
                    "id": str(inc.id),
                    "reference_code": inc.reference_code,
                    "title": inc.title,
                    "severity": inc.severity,
                    "min_clearance_meters": round(route_d, 1) if math.isfinite(route_d) else None,
                }
            )
    out.sort(key=lambda item: item["min_clearance_meters"] or 9999.0)
    return out


def _build_perpendicular_detour_point(
    seg_lat_a: float,
    seg_lng_a: float,
    seg_lat_b: float,
    seg_lng_b: float,
    blocking_inc: Incident,
    side: int,
    offset_meters: float = 700.0,
) -> tuple[float, float]:
    cos_lat = max(math.cos(math.radians(blocking_inc.latitude)), 0.2)
    vx = (seg_lng_b - seg_lng_a) * cos_lat
    vy = seg_lat_b - seg_lat_a
    norm = math.hypot(vx, vy) or 1.0
    # Perpendicular unit vectors in local equirectangular tangent space
    d_lat = side * (vx / norm)
    d_lng = side * (-vy / norm / cos_lat)
    deg_per_meter = 1.0 / 111_111.0
    return (
        round(blocking_inc.latitude + d_lat * offset_meters * deg_per_meter, 6),
        round(blocking_inc.longitude + d_lng * offset_meters * deg_per_meter, 6),
    )


class AlternateRouteService:
    def list_active_unresolved_incidents(self, db: Session) -> list[Incident]:
        return list(
            db.scalars(
                select(Incident)
                .where(
                    Incident.deleted_at.is_(None),
                    Incident.merged_into_incident_id.is_(None),
                    Incident.status.notin_(ACTIVE_UNRESOLVED_EXCLUDED),
                )
                .order_by(desc(Incident.fpi_score), desc(Incident.updated_at))
                .limit(250)
            ).all()
        )

    def build_avoid_zones_geojson(
        self, incidents: list[Incident]
    ) -> tuple[dict[str, Any], list[list[list[list[float]]]]]:
        features: list[dict[str, Any]] = []
        multipolygon_coords: list[list[list[list[float]]]] = []
        for inc in incidents:
            ring = build_circle_polygon_ring(
                inc.latitude, inc.longitude, radius_meters=AVOID_RADIUS_METERS
            )
            multipolygon_coords.append([ring])
            features.append(
                {
                    "type": "Feature",
                    "id": str(inc.id),
                    "properties": {
                        "incident_id": str(inc.id),
                        "reference_code": inc.reference_code,
                        "title": inc.title,
                        "category": inc.category,
                        "severity": inc.severity,
                        "status": inc.status,
                        "label": "Danger",
                        "radius_meters": int(AVOID_RADIUS_METERS),
                    },
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [ring],
                    },
                }
            )
        return {"type": "FeatureCollection", "features": features}, multipolygon_coords

    def compute_alternate_route(
        self,
        db: Session,
        *,
        start_lat: float,
        start_lng: float,
        dest_lat: float,
        dest_lng: float,
    ) -> dict[str, Any]:
        settings = get_settings()
        incidents = self.list_active_unresolved_incidents(db)
        avoid_zones_geojson, multipolygon_coords = self.build_avoid_zones_geojson(incidents)

        base_meta: dict[str, Any] = {
            "profile": "driving-car",
            "avoided_incident_count": len(incidents),
            "avoid_radius_meters": int(AVOID_RADIUS_METERS),
            "avoid_zones_geojson": avoid_zones_geojson,
            "start": [start_lng, start_lat],
            "destination": [dest_lng, dest_lat],
        }

        # Never initiate or suggest a route starting/ending inside an active ~150m flood zone.
        for inc in incidents:
            if (
                haversine_meters(start_lat, start_lng, inc.latitude, inc.longitude) <= AVOID_RADIUS_METERS
                or haversine_meters(dest_lat, dest_lng, inc.latitude, inc.longitude) <= AVOID_RADIUS_METERS
            ):
                return {
                    **base_meta,
                    "route_found": False,
                    "status": "NO_ROUTE_FOUND",
                    "error_code": "ENDPOINT_IN_FLOOD_ZONE",
                    "distance_meters": None,
                    "duration_seconds": None,
                    "disclaimer": (
                        "No alternate route found: start or destination is within a reported flood zone. "
                        "Do not enter flooded roads."
                    ),
                    "route_geojson": None,
                }

        api_key = (settings.OPENROUTESERVICE_API_KEY or "").strip()
        google_key = (settings.GOOGLE_MAPS_API_KEY or "").strip()
        if not api_key and google_key:
            return self._compute_via_google_routes(
                google_key=google_key,
                incidents=incidents,
                base_meta=base_meta,
                start_lat=start_lat,
                start_lng=start_lng,
                dest_lat=dest_lat,
                dest_lng=dest_lng,
            )
        if not api_key:
            return {
                **base_meta,
                "route_found": False,
                "status": "SERVICE_UNAVAILABLE",
                "error_code": "ORS_API_KEY_MISSING",
                "distance_meters": None,
                "duration_seconds": None,
                "disclaimer": (
                    "Routing service is currently unavailable (API key not configured). "
                    "Do not enter flooded roads."
                ),
                "route_geojson": None,
            }

        ors_url = f"{settings.OPENROUTESERVICE_BASE_URL.rstrip('/')}/v2/directions/driving-car/geojson"
        ors_payload: dict[str, Any] = {
            "coordinates": [[start_lng, start_lat], [dest_lng, dest_lat]],
        }
        if multipolygon_coords:
            ors_payload["options"] = {
                "avoid_polygons": {
                    "type": "MultiPolygon",
                    "coordinates": multipolygon_coords,
                }
            }

        try:
            with httpx.Client(timeout=12.0) as client:
                resp = client.post(
                    ors_url,
                    json=ors_payload,
                    headers={
                        "Authorization": api_key,
                        "Content-Type": "application/json",
                        "Accept": "application/json, application/geo+json",
                    },
                )
        except Exception as exc:
            logger.warning("OpenRouteService request failed: %s", exc)
            return {
                **base_meta,
                "route_found": False,
                "status": "SERVICE_ERROR",
                "error_code": "ORS_NETWORK_ERROR",
                "distance_meters": None,
                "duration_seconds": None,
                "disclaimer": (
                    "Could not reach the routing service to verify an alternate route. "
                    "Do not enter flooded roads."
                ),
                "route_geojson": None,
            }

        if resp.status_code >= 400:
            err_body: dict[str, Any] = {}
            try:
                err_body = resp.json()
            except Exception:
                err_body = {}
            ors_code = (err_body.get("error") or {}).get("code") if isinstance(err_body.get("error"), dict) else None
            no_route = resp.status_code in {400, 404} and ors_code in {2009, 2010, None}
            logger.info("OpenRouteService returned %s (ors_code=%s)", resp.status_code, ors_code)
            return {
                **base_meta,
                "route_found": False,
                "status": "NO_ROUTE_FOUND" if no_route else "SERVICE_ERROR",
                "error_code": f"ORS_{ors_code or resp.status_code}",
                "distance_meters": None,
                "duration_seconds": None,
                "disclaimer": (
                    "No alternate route avoiding reported flood zones could be found. Do not enter flooded roads."
                    if no_route
                    else "Routing service returned an error. Do not enter flooded roads."
                ),
                "route_geojson": None,
            }

        try:
            data = resp.json()
        except Exception:
            return {
                **base_meta,
                "route_found": False,
                "status": "SERVICE_ERROR",
                "error_code": "ORS_INVALID_JSON",
                "distance_meters": None,
                "duration_seconds": None,
                "disclaimer": "Routing service returned an invalid response. Do not enter flooded roads.",
                "route_geojson": None,
            }

        features = data.get("features") if isinstance(data, dict) else None
        if not features:
            return {
                **base_meta,
                "route_found": False,
                "status": "NO_ROUTE_FOUND",
                "error_code": "ORS_EMPTY_ROUTE",
                "distance_meters": None,
                "duration_seconds": None,
                "disclaimer": (
                    "No alternate route avoiding reported flood zones was found. Do not enter flooded roads."
                ),
                "route_geojson": None,
            }

        if _route_intersects_flood_zones(data, incidents):
            return {
                **base_meta,
                "route_found": False,
                "status": "NO_ROUTE_FOUND",
                "error_code": "ROUTE_VIOLATES_AVOIDANCE",
                "distance_meters": None,
                "duration_seconds": None,
                "disclaimer": (
                    "No route avoiding all reported flood zones was available. Do not enter flooded roads."
                ),
                "route_geojson": None,
            }

        summary = (features[0].get("properties") or {}).get("summary") or {}
        distance_m = summary.get("distance")
        duration_s = summary.get("duration")

        return {
            **base_meta,
            "route_found": True,
            "status": "ROUTE_FOUND",
            "error_code": None,
            "distance_meters": round(float(distance_m), 1) if distance_m is not None else None,
            "duration_seconds": round(float(duration_s), 1) if duration_s is not None else None,
            "disclaimer": ROUTE_CAUTION_DISCLAIMER,
            "corridor_avoided_incidents": _corridor_avoided_summary(
                data, incidents, start_lat, start_lng, dest_lat, dest_lng
            ),
            "blocking_incidents": [],
            "route_geojson": data,
        }

    def _query_google_routes(
        self,
        client: httpx.Client,
        *,
        google_key: str,
        start_lat: float,
        start_lng: float,
        dest_lat: float,
        dest_lng: float,
        intermediates: list[tuple[float, float]] | None = None,
    ) -> tuple[int, dict[str, Any]]:
        payload: dict[str, Any] = {
            "origin": {"location": {"latLng": {"latitude": start_lat, "longitude": start_lng}}},
            "destination": {"location": {"latLng": {"latitude": dest_lat, "longitude": dest_lng}}},
            "travelMode": "DRIVE",
            "languageCode": "en-US",
            "polylineEncoding": "GEO_JSON_LINESTRING",
            "computeAlternativeRoutes": not bool(intermediates),
        }
        if intermediates:
            payload["intermediates"] = [
                {
                    "via": True,
                    "location": {"latLng": {"latitude": lat, "longitude": lng}},
                }
                for lat, lng in intermediates
            ]

        resp = client.post(
            GOOGLE_ROUTES_COMPUTE_URL,
            json=payload,
            headers={
                "X-Goog-Api-Key": google_key,
                "X-Goog-FieldMask": (
                    "routes.duration,"
                    "routes.distanceMeters,"
                    "routes.polyline.geoJsonLinestring,"
                    "routes.legs.steps.navigationInstruction,"
                    "routes.legs.steps.distanceMeters,"
                    "routes.legs.steps.staticDuration"
                ),
                "Content-Type": "application/json",
            },
        )
        try:
            body = resp.json()
        except Exception:
            body = {}
        return resp.status_code, body if isinstance(body, dict) else {}

    def _generate_detour_candidate_lists(
        self,
        hits: list[tuple[Incident, tuple[float, float, float, float], float]],
        incidents: list[Incident],
        offset_m: float,
    ) -> list[list[tuple[float, float]]]:
        """Generate ordered detour `via` waypoint lists for 1-3 blocking incidents."""
        if not hits:
            return []
        capped = hits[:3]
        side_combos: list[tuple[int, ...]]
        if len(capped) == 1:
            side_combos = [(1,), (-1,)]
        elif len(capped) == 2:
            side_combos = [(1, 1), (-1, -1), (1, -1), (-1, 1)]
        else:
            side_combos = [(1, 1, 1), (-1, -1, -1)]

        valid_lists: list[list[tuple[float, float]]] = []
        for sides in side_combos:
            pts: list[tuple[float, float]] = []
            for (inc, seg, _frac), side in zip(capped, sides):
                pt = _build_perpendicular_detour_point(
                    seg[0], seg[1], seg[2], seg[3], inc, side, offset_meters=offset_m
                )
                if all(
                    haversine_meters(pt[0], pt[1], other.latitude, other.longitude)
                    > (AVOID_RADIUS_METERS + 40.0)
                    for other in incidents
                ):
                    pts.append(pt)
            if pts and pts not in valid_lists:
                valid_lists.append(pts)
        return valid_lists

    def _compute_via_google_routes(
        self,
        *,
        google_key: str,
        incidents: list[Incident],
        base_meta: dict[str, Any],
        start_lat: float,
        start_lng: float,
        dest_lat: float,
        dest_lng: float,
    ) -> dict[str, Any]:
        # Each tuple: (geojson, dist_m, dur_s, hits_with_segments, used_via_pts)
        candidates_parsed: list[
            tuple[
                dict[str, Any],
                float | None,
                float | None,
                list[tuple[Incident, tuple[float, float, float, float], float]],
                list[tuple[float, float]],
            ]
        ] = []
        clean: list[tuple[dict[str, Any], float | None, float | None]] = []

        try:
            with httpx.Client(timeout=12.0) as client:
                status_code, data = self._query_google_routes(
                    client,
                    google_key=google_key,
                    start_lat=start_lat,
                    start_lng=start_lng,
                    dest_lat=dest_lat,
                    dest_lng=dest_lng,
                )
                if status_code >= 400:
                    logger.info("Google Routes API returned %s", status_code)
                    return {
                        **base_meta,
                        "route_found": False,
                        "status": "NO_ROUTE_FOUND" if status_code in {400, 404} else "SERVICE_ERROR",
                        "error_code": f"GOOGLE_ROUTES_{status_code}",
                        "distance_meters": None,
                        "duration_seconds": None,
                        "disclaimer": (
                            "Routing service could not verify a flood-avoiding route. Do not enter flooded roads."
                        ),
                        "corridor_avoided_incidents": [],
                        "blocking_incidents": [],
                        "route_geojson": None,
                    }

                for route_obj in data.get("routes") or []:
                    parsed = _google_route_to_geojson(route_obj)
                    if not parsed:
                        continue
                    geojson, dist_m, dur_s = parsed
                    hits = _find_intersecting_hits(geojson, incidents)
                    if len(hits) == 0:
                        clean.append((geojson, dist_m, dur_s))
                    candidates_parsed.append((geojson, dist_m, dur_s, hits, []))

                round1_partial: list[
                    tuple[
                        dict[str, Any],
                        float | None,
                        float | None,
                        list[tuple[Incident, tuple[float, float, float, float], float]],
                        list[tuple[float, float]],
                    ]
                ] = []

                if not clean and candidates_parsed:
                    # Pick candidate with fewest flood hits and generate perpendicular detours
                    candidates_parsed.sort(
                        key=lambda c: (len(c[3]), c[1] if c[1] is not None else float("inf"))
                    )
                    best_hits = candidates_parsed[0][3]
                    for offset_m in (450.0, 900.0, 1600.0):
                        for via_pts in self._generate_detour_candidate_lists(best_hits, incidents, offset_m):
                            sc2, d2 = self._query_google_routes(
                                client,
                                google_key=google_key,
                                start_lat=start_lat,
                                start_lng=start_lng,
                                dest_lat=dest_lat,
                                dest_lng=dest_lng,
                                intermediates=via_pts,
                            )
                            if sc2 >= 400:
                                continue
                            for route_obj in d2.get("routes") or []:
                                parsed = _google_route_to_geojson(route_obj)
                                if not parsed:
                                    continue
                                geojson, dist_m, dur_s = parsed
                                hits = _find_intersecting_hits(geojson, incidents)
                                if len(hits) == 0:
                                    clean.append((geojson, dist_m, dur_s))
                                else:
                                    round1_partial.append((geojson, dist_m, dur_s, hits, via_pts))
                        if clean:
                            break

                # Round 2 cascading detour: if Round 1 avoided earlier incident(s) but diverted into another
                if not clean and round1_partial:
                    round1_partial.sort(
                        key=lambda c: (len(c[3]), c[1] if c[1] is not None else float("inf"))
                    )
                    best_partial = round1_partial[0]
                    remaining_hits = best_partial[3]
                    base_via = best_partial[4]
                    for offset_m in (750.0, 1400.0):
                        for extra_via in self._generate_detour_candidate_lists(
                            remaining_hits, incidents, offset_m
                        ):
                            combined_via = (base_via + extra_via)[:4]
                            sc3, d3 = self._query_google_routes(
                                client,
                                google_key=google_key,
                                start_lat=start_lat,
                                start_lng=start_lng,
                                dest_lat=dest_lat,
                                dest_lng=dest_lng,
                                intermediates=combined_via,
                            )
                            if sc3 >= 400:
                                continue
                            for route_obj in d3.get("routes") or []:
                                parsed = _google_route_to_geojson(route_obj)
                                if not parsed:
                                    continue
                                geojson, dist_m, dur_s = parsed
                                hits = _find_intersecting_hits(geojson, incidents)
                                if len(hits) == 0:
                                    clean.append((geojson, dist_m, dur_s))
                        if clean:
                            break
        except Exception as exc:
            logger.warning("Google Routes request failed: %s", exc)
            return {
                **base_meta,
                "route_found": False,
                "status": "SERVICE_ERROR",
                "error_code": "GOOGLE_ROUTES_NETWORK_ERROR",
                "distance_meters": None,
                "duration_seconds": None,
                "disclaimer": (
                    "Could not reach the routing service to verify an alternate route. "
                    "Do not enter flooded roads."
                ),
                "corridor_avoided_incidents": [],
                "blocking_incidents": [],
                "route_geojson": None,
            }

        if clean:
            clean.sort(key=lambda item: item[1] if item[1] is not None else float("inf"))
            best_geojson, best_dist, best_dur = clean[0]
            return {
                **base_meta,
                "route_found": True,
                "status": "ROUTE_FOUND",
                "error_code": None,
                "distance_meters": best_dist,
                "duration_seconds": best_dur,
                "disclaimer": ROUTE_CAUTION_DISCLAIMER,
                "corridor_avoided_incidents": _corridor_avoided_summary(
                    best_geojson, incidents, start_lat, start_lng, dest_lat, dest_lng
                ),
                "blocking_incidents": [],
                "route_geojson": best_geojson,
            }

        blocking_summary: list[dict[str, Any]] = []
        best_attempt = (
            min(candidates_parsed, key=lambda c: len(c[3])) if candidates_parsed else None
        )
        if best_attempt:
            blocking_summary = [
                {
                    "id": str(inc.id),
                    "reference_code": inc.reference_code,
                    "title": inc.title,
                    "severity": inc.severity,
                }
                for inc, _seg, _frac in best_attempt[3]
            ]

        return {
            **base_meta,
            "route_found": False,
            "status": "NO_ROUTE_FOUND",
            "error_code": "ROUTE_VIOLATES_AVOIDANCE" if candidates_parsed else "GOOGLE_ROUTES_EMPTY",
            "distance_meters": None,
            "duration_seconds": None,
            "disclaimer": (
                "No alternate route avoiding all reported flood zones was available. Do not enter flooded roads."
            ),
            "corridor_avoided_incidents": [],
            "blocking_incidents": blocking_summary,
            "route_geojson": None,
        }


alternate_route_service = AlternateRouteService()
