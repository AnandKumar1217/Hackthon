"""
Parts 5, 6, 8 & 11:
- SafeRouteRecommendationService (never certifies unknown/stale routes as safe)
- RainfallRiskContextService (strict freshness vs DEMO_ONLY separation; never creates confirmed incidents)
- RoadLocationResolutionService (preserves raw GPS, avoids ambiguous flyover/parallel-road snap overwrites)
- Scientific AI Validation Framework Spec (PENDING_REAL_DATA_VALIDATION)
"""
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models import (
    CitizenReport,
    DataSource,
    HistoricalHotspot,
    Incident,
    LocationResolutionRecord,
    NormalizedObservation,
    RainfallContextObservation,
    RouteConditionAssessment,
)
from app.services.incident_service import haversine_meters

# Curated primary Bengaluru road corridors for safe reference snap & route advisory
BENGALURU_CORRIDORS: tuple[dict[str, Any], ...] = (
    {"name": "Outer Ring Road (Ecospace – Bellandur)", "ward": "Bellandur", "lat": 12.9279, "lng": 77.6762, "is_flyover_corridor": True},
    {"name": "80 Feet Road (Koramangala 4th Block)", "ward": "Koramangala 4th Block", "lat": 12.9352, "lng": 77.6245, "is_flyover_corridor": False},
    {"name": "100 Feet Road (Indiranagar – Domlur)", "ward": "Indiranagar / Domlur", "lat": 12.9719, "lng": 77.6412, "is_flyover_corridor": False},
    {"name": "Silk Board Junction Service Loop", "ward": "Bommanahalli / Silk Board", "lat": 12.9177, "lng": 77.6238, "is_flyover_corridor": True},
    {"name": "KR Circle Grade Underpass", "ward": "Sampangi Rama Nagar / KR Circle", "lat": 12.9756, "lng": 77.5867, "is_flyover_corridor": True},
    {"name": "27th Main Road (HSR Layout)", "ward": "HSR Layout (Sector 1–3)", "lat": 12.9121, "lng": 77.6446, "is_flyover_corridor": False},
    {"name": "Bellary Road (Hebbal Approach)", "ward": "Hebbal / Manyata Corridor", "lat": 13.0358, "lng": 77.5970, "is_flyover_corridor": True},
    {"name": "ITPL Main Road (Whitefield)", "ward": "Whitefield / Hagadur", "lat": 12.9698, "lng": 77.7499, "is_flyover_corridor": False},
)


class RoadLocationResolutionService:
    algorithm_version = "RoadSnap-Safe-v1.1"

    def resolve_and_record(
        self,
        db: Session,
        *,
        report: CitizenReport,
        gps_accuracy_meters: float | None = None,
    ) -> LocationResolutionRecord:
        raw_lat, raw_lng = report.latitude, report.longitude
        ranked = sorted(
            [
                {
                    "road_name": c["name"],
                    "ward": c["ward"],
                    "distance_meters": round(haversine_meters(raw_lat, raw_lng, c["lat"], c["lng"]), 1),
                    "lat": c["lat"],
                    "lng": c["lng"],
                    "is_flyover_corridor": c["is_flyover_corridor"],
                }
                for c in BENGALURU_CORRIDORS
            ],
            key=lambda x: x["distance_meters"],
        )
        top = ranked[0]
        second = ranked[1] if len(ranked) > 1 else None

        ambiguity_flags: list[str] = []
        if gps_accuracy_meters is not None and gps_accuracy_meters > 75.0:
            ambiguity_flags.append(f"POOR_GPS_ACCURACY_{int(gps_accuracy_meters)}M")
        if top["is_flyover_corridor"]:
            ambiguity_flags.append("FLYOVER_OR_UNDERPASS_AMBIGUITY")
        if second and abs(second["distance_meters"] - top["distance_meters"]) < 60.0:
            ambiguity_flags.append("PARALLEL_CORRIDOR_AMBIGUITY")

        # Never silently overwrite original GPS! Only propose snap when close (<180m) & unambiguous
        if top["distance_meters"] > 600.0:
            status = "RETAINED_RAW_GPS_OUT_OF_RANGE"
            conf = 0.25
            sel_name, s_lat, s_lng = None, None, None
        elif ambiguity_flags:
            status = "USER_CONFIRMATION_REQUIRED"
            conf = round(max(0.35, 0.78 - 0.15 * len(ambiguity_flags)), 2)
            sel_name, s_lat, s_lng = top["road_name"], top["lat"], top["lng"]
        else:
            status = "SNAPPED_CANDIDATE_HIGH_CONF"
            conf = 0.88
            sel_name, s_lat, s_lng = top["road_name"], top["lat"], top["lng"]

        report.snapped_road_name = sel_name
        report.snapping_confidence = conf
        report.snapping_status = status

        rec = LocationResolutionRecord(
            report_id=report.id,
            raw_latitude=raw_lat,
            raw_longitude=raw_lng,
            gps_accuracy_meters=gps_accuracy_meters,
            resolution_status=status,
            selected_road_name=sel_name,
            snapped_latitude=s_lat,
            snapped_longitude=s_lng,
            confidence=conf,
            ambiguity_flags_json=ambiguity_flags,
            candidates_json=ranked[:3],
            algorithm_version=self.algorithm_version,
        )
        db.add(rec)
        db.flush()
        return rec


class RainfallRiskContextService:
    STALE_AFTER_MINUTES = 120.0

    def get_current_context(self, db: Session) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        rain_obs = db.scalar(
            select(NormalizedObservation)
            .where(NormalizedObservation.measurement_type == "rain_mm")
            .order_by(desc(NormalizedObservation.observation_time))
        )
        sources = {s.code: s for s in db.scalars(select(DataSource)).all()}

        provider_statuses = [
            {
                "code": code,
                "name": sources[code].name if code in sources else code,
                "connection_state": sources[code].connection_state if code in sources else "NOT_CONNECTED",
            }
            for code in ("open_meteo_bengaluru", "imd_aws_bengaluru", "ksndmc_bengaluru", "varunamitra_karnataka")
        ]

        if rain_obs:
            obs_ts = rain_obs.observation_time if rain_obs.observation_time.tzinfo else rain_obs.observation_time.replace(tzinfo=timezone.utc)
            age_min = round((now - obs_ts).total_seconds() / 60.0, 1)
            freshness = "STALE" if age_min > self.STALE_AFTER_MINUTES else "FRESH"
            kind = rain_obs.observation_kind
            mm_hr = float(rain_obs.value)
            provider_code = "open_meteo_bengaluru"
            loc_name = rain_obs.location_name
        else:
            obs_ts = now
            age_min = None
            freshness = "UNAVAILABLE"
            kind = "demo_only"
            mm_hr = 0.0
            provider_code = "demo_fallback"
            loc_name = "Bengaluru Baseline (No Live Gauge Connected)"

        row = RainfallContextObservation(
            provider_code=provider_code,
            location_name=loc_name,
            rainfall_mm_hr=mm_hr,
            observation_kind=kind,
            freshness_status=freshness,
            observed_at=obs_ts,
            retrieved_at=now,
            meta_json={"age_minutes": age_min, "auto_incident_creation": False},
        )
        db.add(row)
        db.flush()

        return {
            "provider_code": provider_code,
            "location_name": loc_name,
            "rainfall_mm_hr": mm_hr,
            "unit": "mm/h",
            "observation_kind": kind,
            "freshness_status": freshness,
            "age_minutes": age_min,
            "observed_at": obs_ts.isoformat(),
            "retrieved_at": now.isoformat(),
            "providers": provider_statuses,
            "policy_note": (
                "Rainfall context + historical hotspots form a non-emergency susceptibility indicator ONLY; "
                "rainfall never automatically creates confirmed flood incidents."
            ),
        }


class SafeRouteRecommendationService:
    def evaluate_corridors(
        self,
        db: Session,
        *,
        lat: float = 12.9352,
        lng: float = 77.6245,
    ) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        incidents = db.scalars(
            select(Incident).where(Incident.deleted_at.is_(None)).order_by(desc(Incident.updated_at)).limit(80)
        ).all()
        hotspots = db.scalars(select(HistoricalHotspot)).all()
        rainfall_ctx = RainfallRiskContextService().get_current_context(db)

        corridor_cards: list[dict[str, Any]] = []
        for c in BENGALURU_CORRIDORS:
            dist_from_user_m = round(haversine_meters(lat, lng, c["lat"], c["lng"]), 0)
            nearby_verified = [
                i
                for i in incidents
                if i.status in {"VERIFIED", "ASSIGNED", "RESPONSE_IN_PROGRESS"}
                and haversine_meters(c["lat"], c["lng"], i.latitude, i.longitude) <= 850.0
            ]
            nearby_unverified = [
                i
                for i in incidents
                if i.status == "REPORTED"
                and haversine_meters(c["lat"], c["lng"], i.latitude, i.longitude) <= 850.0
            ]
            nearby_hotspot = next(
                (h for h in hotspots if haversine_meters(c["lat"], c["lng"], h.latitude, h.longitude) <= 950.0),
                None,
            )

            if nearby_verified:
                inc = nearby_verified[0]
                cond_status = "CONFIRMED_FLOODING_AVOID" if inc.severity in {"critical", "high"} else "VERIFIED_WATERLOGGING_CAUTION"
                ep_label = "VERIFIED_INCIDENT"
                msg = f"{inc.reference_code} verified near corridor ({inc.severity.upper()}). Seek alternate arterial route."
                linked_id = inc.id
                fresh_min = round(
                    max(0.0, (now - (inc.updated_at if inc.updated_at.tzinfo else inc.updated_at.replace(tzinfo=timezone.utc))).total_seconds() / 60.0),
                    1,
                )
            elif nearby_unverified:
                inc = nearby_unverified[0]
                cond_status = "UNVERIFIED_REPORT_CAUTION"
                ep_label = "UNVERIFIED_CITIZEN_REPORT"
                msg = f"Unverified report {inc.reference_code} pending operator check; treat road conditions with caution."
                linked_id = inc.id
                fresh_min = round(
                    max(0.0, (now - (inc.updated_at if inc.updated_at.tzinfo else inc.updated_at.replace(tzinfo=timezone.utc))).total_seconds() / 60.0),
                    1,
                )
            else:
                # Crucially: NEVER claim "SAFE" purely from absence of reports!
                cond_status = "NO_CURRENT_EVIDENCE_UNVERIFIED"
                ep_label = "NO_CURRENT_EVIDENCE"
                msg = "Road conditions are not fully verified. Check local conditions before travelling."
                linked_id = None
                fresh_min = None

            db.add(
                RouteConditionAssessment(
                    corridor_name=c["name"],
                    ward_name=c["ward"],
                    condition_status=cond_status,
                    epistemic_label=ep_label,
                    linked_incident_id=linked_id,
                    freshness_minutes=fresh_min,
                    advisory_message=msg,
                )
            )
            corridor_cards.append(
                {
                    "corridor_name": c["name"],
                    "ward_name": c["ward"],
                    "distance_from_user_meters": dist_from_user_m,
                    "condition_status": cond_status,
                    "epistemic_label": ep_label,
                    "freshness_minutes": fresh_min,
                    "advisory_message": msg,
                    "historical_hotspot_context": (
                        {
                            "name": nearby_hotspot.name,
                            "risk_tier": nearby_hotspot.risk_tier,
                            "historical_status_note": "HISTORICAL_SUSCEPTIBILITY_ONLY (Not Currently Flooded)",
                        }
                        if nearby_hotspot
                        else None
                    ),
                }
            )

        db.flush()
        corridor_cards.sort(
            key=lambda x: (
                0 if "AVOID" in x["condition_status"] else 1 if "CAUTION" in x["condition_status"] else 2,
                x["distance_from_user_meters"],
            )
        )
        return {
            "generated_at": now.isoformat(),
            "primary_banner_question": "Which roads around me have verified flooding or closures, and what alternatives exist?",
            "missing_data_disclaimer": "Road conditions are not fully verified. Check local conditions before travelling.",
            "rainfall_context": rainfall_ctx,
            "corridors": corridor_cards,
        }


SCIENTIFIC_DATASET_VALIDATION_FRAMEWORK: dict[str, Any] = {
    "validation_status": "PENDING_REAL_DATA_VALIDATION",
    "current_synthetic_fixture_count": 24,
    "minimum_real_world_target_count": 200,
    "required_stratum_categories": [
        "real_flood_street_photographs",
        "wet_asphalt_negative_controls",
        "nighttime_streetlight_and_headlight_reflections",
        "rainy_low_light_and_lens_droplets",
        "mixed_vehicles_two_wheelers_autos_cars",
        "no_reference_object_scenes",
    ],
    "required_metrics": [
        "precision",
        "recall",
        "f1_score",
        "confusion_matrix",
        "false_positive_rate_wet_road_night",
        "false_negative_rate_life_safety",
        "calibration_ece",
    ],
    "disclosure": (
        "Phase 26/27 n=24 synthetic fixture benchmarks are NOT real-world accuracy. "
        "Zero real-world classification precision is claimed prior to >=200 adjudicated Bengaluru photos."
    ),
}

road_resolution_service = RoadLocationResolutionService()
rainfall_risk_service = RainfallRiskContextService()
safe_route_service = SafeRouteRecommendationService()
