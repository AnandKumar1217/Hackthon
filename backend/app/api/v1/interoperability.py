"""
Phase 20 Global Standards, Geospatial Interoperability & Open Data Exchange Router.
Exposes versioned, RBAC-aware endpoints for GeoJSON, OGC API Features, GeoPackage,
WMS/WMTS/WFS Capabilities, CRS Transformation, STAC 1.0.0, COG Inspection,
OGC SensorThings v1.1, OASIS CAP v1.2, and Governance Exchange History.
"""
from datetime import datetime, timezone
import hmac
from typing import Any
import uuid

from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, Response, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.dependencies import get_optional_user, require_roles
from app.integrations.normalization import upsert_normalized_observations
from app.interoperability.adapters.mock_providers import get_mock_interoperability_fixtures
from app.interoperability.importers.feature_exchange import import_geojson_dataset, import_geopackage_upload
from app.interoperability.integrations_bridge import normalize_sensorthings_push
from app.interoperability.serializers.capabilities import build_ows_capabilities
from app.interoperability.serializers.cap import parse_and_validate_cap_xml, serialize_cap_alert_json_and_xml
from app.interoperability.serializers.geojson_ogc import OGC_COLLECTIONS, build_geojson_collection
from app.interoperability.serializers.geopackage import export_features_to_geopackage_bytes
from app.interoperability.serializers.sensorthings import list_sensorthings_observations, list_sensorthings_things
from app.interoperability.serializers.stac_cog import (
    build_stac_catalog_from_observations,
    inspect_geotiff_or_cog_bytes,
    validate_stac_item,
)
from app.interoperability.standards.registry import list_standards_catalog
from app.interoperability.transformations.crs import (
    BENGALURU_CRS_POLICY,
    crs_to_wgs84_lon_lat,
    normalize_crs_identifier,
    wgs84_lon_lat_to_crs,
)
from app.interoperability.validators.geometry import validate_and_normalize_geometry
from app.models import AuditLog, DataSource, Incident, InteroperabilityExchangeLog, User, UserRole

router = APIRouter(prefix="/interoperability", tags=["Phase 20 Geospatial Interoperability & Standards"])


def _parse_bbox(bbox: str | None) -> tuple[float, float, float, float] | None:
    if not bbox:
        return None
    parts = [p.strip() for p in bbox.split(",")]
    if len(parts) != 4:
        raise HTTPException(status_code=422, detail="bbox must contain 4 comma-separated floats: minLon,minLat,maxLon,maxLat.")
    try:
        vals = tuple(float(p) for p in parts)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="bbox contains non-numeric coordinates.") from exc
    if vals[0] > vals[2] or vals[1] > vals[3]:
        raise HTTPException(status_code=422, detail="bbox min coordinate must be <= max coordinate.")
    return vals  # type: ignore[return-value]


def _parse_datetime_interval(dt_param: str | None) -> tuple[datetime | None, datetime | None]:
    if not dt_param:
        return None, None
    raw = dt_param.strip()
    try:
        if "/" in raw:
            lo_s, hi_s = raw.split("/", 1)
            lo = None if lo_s in {"", ".."} else datetime.fromisoformat(lo_s.replace("Z", "+00:00"))
            hi = None if hi_s in {"", ".."} else datetime.fromisoformat(hi_s.replace("Z", "+00:00"))
            return lo, hi
        single = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return single, single
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid RFC 3339 datetime interval '{dt_param}'.") from exc


# ---------------------------------------------------------------------------
# 1. Standards Registry, CRS Policy & Authority Interoperability Overview
# ---------------------------------------------------------------------------
@router.get("/standards")
def get_standards_catalog():
    return {
        "platform": "FLOODGUARD",
        "standards": list_standards_catalog(),
        "crs_policy": BENGALURU_CRS_POLICY,
    }


@router.get("/crs-policy")
def get_crs_policy():
    return BENGALURU_CRS_POLICY


@router.get("/overview")
def get_interoperability_overview(
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    sources = db.scalars(select(DataSource).order_by(DataSource.name)).all()
    logs = db.scalars(
        select(InteroperabilityExchangeLog)
        .order_by(desc(InteroperabilityExchangeLog.imported_or_exported_at))
        .limit(20)
    ).all()
    settings = get_settings()
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "crs_policy": BENGALURU_CRS_POLICY,
        "standards": list_standards_catalog(),
        "adapter_summary": [
            {
                "code": s.code,
                "name": s.name,
                "provider": s.provider,
                "category": s.category,
                "connection_state": s.connection_state,
                "last_successful_sync_at": s.last_successful_sync_at.isoformat() if s.last_successful_sync_at else None,
                "data_freshness": s.data_freshness,
                "licence": s.licence,
                "coverage_area": s.coverage_area,
                "honesty_disclosure": s.honesty_disclosure,
            }
            for s in sources
        ],
        "recent_exchanges": [
            {
                "id": str(x.id),
                "direction": x.direction,
                "standard_name": x.standard_name,
                "dataset_key": x.dataset_key,
                "source_classification": x.source_classification,
                "source_owner": x.source_owner,
                "licence": x.licence,
                "original_crs": x.original_crs,
                "target_crs": x.target_crs,
                "validation_status": x.validation_status,
                "records_accepted": x.records_accepted,
                "records_rejected": x.records_rejected,
                "validation_errors": x.validation_errors,
                "imported_or_exported_at": x.imported_or_exported_at.isoformat(),
                "actor_role": x.actor_role,
            }
            for x in logs
        ],
        "openapi_docs_path": None if settings.ENVIRONMENT.lower() == "production" else "/docs",
        "mock_fixtures_endpoint": "/api/v1/interoperability/mock-fixtures",
    }


@router.get("/mock-fixtures")
def fetch_mock_interoperability_fixtures(
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
):
    return get_mock_interoperability_fixtures()


# ---------------------------------------------------------------------------
# 2. CRS Transformation & Geometry Validation API
# ---------------------------------------------------------------------------
class TransformRequest(BaseModel):
    x: float
    y: float
    source_crs: str = "EPSG:4326"
    target_crs: str = "EPSG:32643"
    epsg4326_lat_first: bool = False


@router.post("/transform")
def transform_coordinates(payload: TransformRequest):
    try:
        src_norm = normalize_crs_identifier(payload.source_crs)
        tgt_norm = normalize_crs_identifier(payload.target_crs)
        lon, lat = crs_to_wgs84_lon_lat(
            payload.x,
            payload.y,
            src_norm,
            epsg4326_lat_first=payload.epsg4326_lat_first,
        )
        res = wgs84_lon_lat_to_crs(lon, lat, tgt_norm)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return {
        "source_crs": src_norm,
        "target_crs": res.target_crs,
        "unit": res.unit,
        "wgs84_lon_lat": [lon, lat],
        "transformed_xy": [res.x, res.y],
        "bengaluru_metric_crs_note": "EPSG:32643 (WGS 84 / UTM zone 43N) recommended for metre calculations in Bengaluru.",
    }


# ---------------------------------------------------------------------------
# 3. OGC API - Features (Core + CRS) & Public-Safe GeoJSON Endpoints
# ---------------------------------------------------------------------------
@router.get("/ogc")
def ogc_landing_page():
    return {
        "title": "FLOODGUARD Bengaluru OGC API - Features",
        "description": (
            "Standards-based public-safe geospatial exchange for Bengaluru flood situation data. "
            "Citizen phone numbers, residential locations, and restricted substation assets are excluded."
        ),
        "links": [
            {"rel": "self", "type": "application/json", "href": "/api/v1/interoperability/ogc"},
            {"rel": "conformance", "type": "application/json", "href": "/api/v1/interoperability/ogc/conformance"},
            {"rel": "data", "type": "application/json", "href": "/api/v1/interoperability/ogc/collections"},
            {"rel": "service-desc", "type": "application/vnd.oai.openapi+json", "href": "/openapi.json"},
        ],
    }


@router.get("/ogc/conformance")
def ogc_conformance():
    return {
        "conformsTo": [
            "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core",
            "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson",
            "http://www.opengis.net/spec/ogcapi-features-2/1.0/conf/crs",
        ],
        "self_assessment_disclosure": "Core behaviors verified via automated internal conformance tests; formal OGC CITE teamengine certification is not claimed.",
    }


@router.get("/ogc/collections")
def ogc_collections():
    return {
        "links": [{"rel": "self", "type": "application/json", "href": "/api/v1/interoperability/ogc/collections"}],
        "collections": [
            {
                **c,
                "links": [
                    {
                        "rel": "items",
                        "type": "application/geo+json",
                        "href": f"/api/v1/interoperability/ogc/collections/{c['id']}/items",
                    }
                ],
            }
            for c in OGC_COLLECTIONS
        ],
    }


@router.get("/ogc/collections/{collection_id}/items")
def ogc_collection_items(
    collection_id: str,
    bbox: str | None = Query(default=None, description="minLon,minLat,maxLon,maxLat in WGS84"),
    datetime_filter: str | None = Query(default=None, alias="datetime"),
    crs: str = Query(default="CRS84"),
    limit: int = Query(default=50, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    bbox_tuple = _parse_bbox(bbox)
    since_dt, until_dt = _parse_datetime_interval(datetime_filter)
    try:
        norm_crs = normalize_crs_identifier(crs)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    is_auth = bool(user and user.role in {UserRole.OPERATOR, UserRole.ADMIN})
    try:
        fc, total = build_geojson_collection(
            db,
            collection_id=collection_id,
            bbox=bbox_tuple,
            since_dt=since_dt,
            until_dt=until_dt,
            target_crs=norm_crs,
            limit=limit,
            offset=offset,
            include_non_public_restricted=False if not is_auth else False,  # Always redact substations in OGC public items
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    links = [
        {"rel": "self", "type": "application/geo+json", "href": f"/api/v1/interoperability/ogc/collections/{collection_id}/items?limit={limit}&offset={offset}"}
    ]
    if offset + limit < total:
        links.append(
            {"rel": "next", "type": "application/geo+json", "href": f"/api/v1/interoperability/ogc/collections/{collection_id}/items?limit={limit}&offset={offset + limit}"}
        )
    fc["links"] = links
    return fc


# ---------------------------------------------------------------------------
# 4. WMS / WMTS / WFS Capabilities Gateway
# ---------------------------------------------------------------------------
@router.get("/ows/capabilities")
def get_ows_capabilities(
    service: str = Query(default="WMS", pattern="^(WMS|WMTS|WFS)$"),
    format: str = Query(default="json", pattern="^(json|xml)$"),
):
    try:
        cap = build_ows_capabilities(service=service)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if format == "xml":
        return Response(content=cap["capabilities_xml"], media_type="application/xml")
    return cap


# ---------------------------------------------------------------------------
# 5. GeoJSON & GeoPackage Import / Export with Governance Logging
# ---------------------------------------------------------------------------
class GeoJsonImportRequest(BaseModel):
    dataset_key: str = Field(min_length=3, max_length=64)
    dataset_name: str = Field(min_length=3, max_length=160)
    category: str = Field(default="imported_vector", max_length=48)
    source_owner: str = Field(min_length=2, max_length=160)
    source_classification: str = Field(default="open_licensed")
    licence: str = Field(min_length=2, max_length=140)
    source_url: str = Field(default="")
    declared_crs: str | None = Field(default=None)
    epsg4326_lat_first: bool = Field(default=False)
    feature_type: str = Field(default="imported_layer_feature", max_length=48)
    geojson: dict[str, Any]


@router.get("/vectors/export")
def export_vector_geojson(
    collection_id: str = Query(default="flood_incidents_public"),
    crs: str = Query(default="EPSG:4326"),
    limit: int = Query(default=200, ge=1, le=500),
    actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        norm_crs = normalize_crs_identifier(crs)
        fc, total = build_geojson_collection(db, collection_id=collection_id, target_crs=norm_crs, limit=limit)
    except (KeyError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    db.add(
        InteroperabilityExchangeLog(
            direction="export",
            standard_name="GEOJSON_RFC7946",
            dataset_key=collection_id,
            source_classification="citizen_generated" if "incident" in collection_id else "open_licensed",
            source_owner="FLOODGUARD Platform Export",
            licence="Platform Governance Restricted Export",
            original_crs="EPSG:4326",
            target_crs=norm_crs,
            validation_status="VALID",
            records_accepted=fc["numberReturned"],
            records_rejected=0,
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
        )
    )
    db.commit()
    return fc


@router.post("/vectors/import", status_code=status.HTTP_201_CREATED)
def import_vector_geojson(
    payload: GeoJsonImportRequest,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        return import_geojson_dataset(
            db,
            dataset_key=payload.dataset_key,
            dataset_name=payload.dataset_name,
            category=payload.category,
            source_owner=payload.source_owner,
            source_classification=payload.source_classification,
            licence=payload.licence,
            source_url=payload.source_url,
            declared_crs=payload.declared_crs,
            epsg4326_lat_first=payload.epsg4326_lat_first,
            feature_type=payload.feature_type,
            geojson_payload=payload.geojson,
            actor=actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/geopackage/export")
def export_geopackage(
    collection_id: str = Query(default="bengaluru_wards"),
    limit: int = Query(default=200, ge=1, le=500),
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        fc, _ = build_geojson_collection(db, collection_id=collection_id, target_crs="EPSG:4326", limit=limit)
        gpkg_bytes = export_features_to_geopackage_bytes(layer_name=collection_id, features=fc["features"])
    except (KeyError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    now = datetime.now(timezone.utc)
    db.add(
        InteroperabilityExchangeLog(
            direction="export",
            standard_name="OGC_GEOPACKAGE_1_3",
            dataset_key=collection_id,
            source_classification="open_licensed",
            source_owner="FLOODGUARD OGC GeoPackage Exporter",
            licence="Platform Governance Restricted Export",
            original_crs="EPSG:4326",
            target_crs="EPSG:4326",
            validation_status="VALID",
            records_accepted=len(fc["features"]),
            records_rejected=0,
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
        )
    )
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="GEOPACKAGE_EXPORTED",
            target_id=collection_id,
            details=f"Operator exported {len(fc['features'])} features as OGC GeoPackage (.gpkg).",
        )
    )
    db.commit()
    fname = f"floodguard_{collection_id}_{now.strftime('%Y%m%d_%H%M%S')}.gpkg"
    return Response(
        content=gpkg_bytes,
        media_type="application/geopackage+sqlite3",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/geopackage/import", status_code=status.HTTP_201_CREATED)
async def import_geopackage(
    dataset_key: str = Query(min_length=3, max_length=64),
    dataset_name: str = Query(min_length=3, max_length=160),
    source_owner: str = Query(min_length=2, max_length=160),
    source_classification: str = Query(default="open_licensed"),
    licence: str = Query(min_length=2, max_length=140),
    file: UploadFile = File(...),
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    raw_bytes = await file.read()
    if len(raw_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="GeoPackage upload exceeds 10 MB interoperability limit.")
    try:
        return import_geopackage_upload(
            db,
            raw_bytes=raw_bytes,
            dataset_key=dataset_key,
            dataset_name=dataset_name,
            source_owner=source_owner,
            source_classification=source_classification,
            licence=licence,
            actor=actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# 6. STAC 1.0.0 & Binary GeoTIFF / COG Inspection
# ---------------------------------------------------------------------------
@router.get("/stac/catalog")
def get_stac_catalog(
    limit: int = Query(default=20, ge=1, le=100),
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return build_stac_catalog_from_observations(db, limit=limit)


@router.post("/stac/validate")
def validate_stac_item_endpoint(
    payload: dict[str, Any],
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        res = validate_stac_item(payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    db.add(
        InteroperabilityExchangeLog(
            direction="validate",
            standard_name="STAC_1_0_0",
            dataset_key=res["id"][:80],
            source_classification="open_licensed",
            source_owner="External STAC Item Validation",
            licence=str((payload.get("properties") or {}).get("licence", "STAC Spec Verification")),
            original_crs=f"EPSG:{res['proj_epsg']}" if isinstance(res["proj_epsg"], int) else "EPSG:4326",
            target_crs="EPSG:4326",
            resolution_or_units=f"gsd={res['gsd_meters']}m",
            validation_status="VALID",
            records_accepted=1,
            records_rejected=0,
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
        )
    )
    db.commit()
    return res


@router.post("/cog/inspect")
async def inspect_cog_header(
    file: UploadFile = File(...),
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
):
    raw_bytes = await file.read()
    if len(raw_bytes) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Raster file exceeds 15 MB header inspection limit.")
    try:
        return inspect_geotiff_or_cog_bytes(raw_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# 7. OGC SensorThings API v1.1 Bridge
# ---------------------------------------------------------------------------
@router.get("/sensorthings/Things")
def get_sensorthings_things(
    limit: int = Query(default=25, ge=1, le=100),
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return list_sensorthings_things(db, limit=limit)


@router.get("/sensorthings/Observations")
def get_sensorthings_observations(
    source_id: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return list_sensorthings_observations(db, source_id=source_id, limit=limit, offset=offset)


@router.post("/sensorthings/Observations", status_code=status.HTTP_201_CREATED)
def ingest_sensorthings_observation(
    payload: dict[str, Any],
    x_sensor_token: str | None = Header(default=None),
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    expected_token = get_settings().SENSOR_INGEST_TOKEN.strip()
    if expected_token and (not x_sensor_token or not hmac.compare_digest(x_sensor_token.strip(), expected_token)):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid sensor gateway token.")
    try:
        normalized = normalize_sensorthings_push(payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    ins, skip = upsert_normalized_observations(db, [normalized], stale_after_minutes=30)
    db.add(
        InteroperabilityExchangeLog(
            direction="import",
            standard_name="OGC_SENSORTHINGS_1_1",
            dataset_key=normalized["source_observation_id"][:80],
            source_classification="partner_provided",
            source_owner="Authorized OGC SensorThings Feed",
            licence="Protected Municipal Sensor Feed",
            original_crs="EPSG:4326",
            target_crs="EPSG:4326",
            resolution_or_units=f"{normalized['measurement_type']} ({normalized['unit']})",
            validation_status=normalized["quality_status"],
            records_accepted=ins,
            records_rejected=0,
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
        )
    )
    db.commit()
    return {"inserted": ins, "duplicates_skipped": skip, "quality_status": normalized["quality_status"]}


# ---------------------------------------------------------------------------
# 8. OASIS Common Alerting Protocol (CAP) v1.2 Exchange
# ---------------------------------------------------------------------------
@router.get("/alerts/cap")
def generate_cap_alert(
    incident_id: str | None = None,
    format: str = Query(default="json", pattern="^(json|xml)$"),
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    if incident_id:
        try:
            inc_uuid = uuid.UUID(incident_id)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Invalid incident UUID format.") from exc
        inc = db.get(Incident, inc_uuid)
        if not inc:
            raise HTTPException(status_code=404, detail="Incident not found.")
        res = serialize_cap_alert_json_and_xml(
            alert_id=f"FG-CAP-{inc.reference_code}",
            event=f"Urban Flooding ({inc.category})",
            headline=inc.title,
            description=inc.summary,
            severity=inc.severity,
            status="Exercise" if inc.status in {"VERIFIED", "ASSIGNED", "RESPONSE_IN_PROGRESS"} else "Test",
            latitude=float(inc.public_latitude or round(inc.latitude, 3)),
            longitude=float(inc.public_longitude or round(inc.longitude, 3)),
            area_desc=f"{inc.address_label} (Approximate Public Radius)",
            verified_incident=inc.status in {"VERIFIED", "ASSIGNED", "RESPONSE_IN_PROGRESS"},
        )
    else:
        res = serialize_cap_alert_json_and_xml(
            alert_id="FG-CAP-BLR-TEMPLATE-01",
            event="Urban Waterlogging Exercise Template",
            headline="FLOODGUARD Bengaluru CAP v1.2 Interoperability Preview",
            description="Sample non-statutory CAP v1.2 alert envelope formatted for emergency exchange validation.",
            severity="Moderate",
            status="Test",
            verified_incident=False,
        )
    if format == "xml":
        return Response(content=res["cap_xml"], media_type="application/xml")
    return res


class CapXmlValidateRequest(BaseModel):
    cap_xml: str


@router.post("/alerts/cap/validate")
def validate_incoming_cap_xml(
    payload: CapXmlValidateRequest,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        parsed = parse_and_validate_cap_xml(payload.cap_xml)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    db.add(
        InteroperabilityExchangeLog(
            direction="validate",
            standard_name="OASIS_CAP_1_2",
            dataset_key=str(parsed["identifier"])[:80],
            source_classification="partner_provided",
            source_owner=str(parsed["sender"]),
            licence="Emergency CAP Interoperability",
            original_crs="EPSG:4326",
            target_crs="EPSG:4326",
            validation_status="VALID",
            records_accepted=1,
            records_rejected=0,
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
        )
    )
    db.commit()
    return parsed
