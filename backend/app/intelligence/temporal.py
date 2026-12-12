"""
Phase 15 Temporal Flood Intelligence Engine.
Combines incident timelines, spatial recurrence, rainfall history correlation,
source freshness, conflicting evidence detection, and staleness checks without
representing historical patterns or forecasts as active ground-truth flooding.
"""
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models import (
    AIAssessment,
    CitizenReport,
    DataSource,
    HistoricalHotspot,
    Incident,
    IncidentReport,
    NormalizedObservation,
    ResponseEvent,
    Ward,
)
from app.services.incident_service import haversine_meters


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def analyze_incident_temporal_context(db: Session, incident: Incident) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    ward = db.get(Ward, incident.ward_id)

    events = db.scalars(
        select(ResponseEvent)
        .where(ResponseEvent.incident_id == incident.id)
        .order_by(ResponseEvent.created_at.asc())
    ).all()
    links = db.scalars(select(IncidentReport).where(IncidentReport.incident_id == incident.id)).all()
    rep_ids = [l.report_id for l in links]
    reports = (
        db.scalars(
            select(CitizenReport)
            .where(CitizenReport.id.in_(rep_ids), CitizenReport.deleted_at.is_(None))
            .order_by(CitizenReport.reported_at.asc())
        ).all()
        if rep_ids
        else []
    )
    latest_ai = db.scalar(
        select(AIAssessment)
        .where(AIAssessment.incident_id == incident.id)
        .order_by(AIAssessment.version_number.desc())
    )

    # 1. Nearby active/recent incidents within 300m across time (repeated observations)
    all_incidents = db.scalars(select(Incident).where(Incident.deleted_at.is_(None))).all()
    nearby_recent: list[dict[str, Any]] = []
    for other in all_incidents:
        if other.id == incident.id:
            continue
        dist_m = haversine_meters(incident.latitude, incident.longitude, other.latitude, other.longitude)
        if dist_m <= 300.0:
            nearby_recent.append(
                {
                    "incident_id": str(other.id),
                    "reference_code": other.reference_code,
                    "status": other.status,
                    "severity": other.severity,
                    "distance_meters": round(dist_m, 1),
                    "created_at": _ensure_utc(other.created_at).isoformat(),
                }
            )

    # 2. Historical hotspots (strictly separated as HISTORICAL context)
    hotspots = db.scalars(select(HistoricalHotspot)).all()
    nearby_hotspots = []
    for hs in hotspots:
        dist_m = haversine_meters(incident.latitude, incident.longitude, hs.latitude, hs.longitude)
        if dist_m <= 1500.0:
            nearby_hotspots.append(
                {
                    "code": hs.code,
                    "name": hs.name,
                    "distance_meters": round(dist_m, 1),
                    "events_last_5_years": hs.events_last_5_years,
                    "risk_tier": hs.risk_tier,
                    "epistemic_label": "HISTORICAL",
                }
            )

    # 3. Rainfall history & forecast correlation (last 24h actual vs forecast separated)
    cutoff_24h = now - timedelta(hours=24)
    rain_obs = db.scalars(
        select(NormalizedObservation)
        .where(
            NormalizedObservation.measurement_type.in_(["rain_mm", "precipitation_mm"]),
            NormalizedObservation.observation_time >= cutoff_24h,
        )
        .order_by(desc(NormalizedObservation.observation_time))
        .limit(40)
    ).all()

    actual_rain_samples = []
    forecast_rain_samples = []
    stale_obs_count = 0
    for o in rain_obs:
        dist_km = haversine_meters(incident.latitude, incident.longitude, o.latitude, o.longitude) / 1000.0
        if dist_km > 20.0:
            continue
        obs_t = _ensure_utc(o.observation_time)
        is_stale = bool(o.expires_at and now > _ensure_utc(o.expires_at))
        if o.observation_kind == "forecast" and obs_t > now:
            is_stale = False
        if is_stale:
            stale_obs_count += 1
        rec = {
            "source_id": o.source_id,
            "value": o.value,
            "unit": o.unit,
            "distance_km": round(dist_km, 2),
            "observation_time": obs_t.isoformat(),
            "is_stale": is_stale,
            "epistemic_label": "FORECAST" if o.observation_kind == "forecast" else "OBSERVED_MODEL_ANALYSIS",
        }
        if o.observation_kind == "forecast":
            forecast_rain_samples.append(rec)
        else:
            actual_rain_samples.append(rec)

    # 4. Data-source freshness ledger
    sources = db.scalars(select(DataSource)).all()
    disconnected_or_stale = [
        {
            "code": s.code,
            "name": s.name,
            "connection_state": s.connection_state,
            "data_freshness": s.data_freshness,
        }
        for s in sources
        if s.connection_state in {"NOT_CONNECTED", "DISCONNECTED_NOT_INTEGRATED", "STALE", "DEGRADED", "ERROR"}
    ]

    # 5. Conflicting evidence detection
    conflicts: list[dict[str, Any]] = []
    categories = {r.category for r in reports}
    if len(categories) > 1:
        conflicts.append(
            {
                "conflict_type": "CATEGORY_DISAGREEMENT",
                "detail": f"Linked citizen reports specify differing categories: {sorted(categories)}.",
            }
        )
    if latest_ai:
        if latest_ai.detected_category in {"non_flood_image", "uncertain_classification"} and incident.severity in {
            "high",
            "critical",
        }:
            conflicts.append(
                {
                    "conflict_type": "VISUAL_SEVERITY_MISMATCH",
                    "detail": (
                        f"Incident severity is '{incident.severity}' while CV heuristic classifier flagged "
                        f"'{latest_ai.detected_category}' (confidence {round(latest_ai.confidence_score, 2)}). "
                        "Retain visibility for human review (night glare, shadow, or occlusion may mask flooding)."
                    ),
                }
            )
        if bool((latest_ai.quality_json or {}).get("possible_screenshot")):
            conflicts.append(
                {
                    "conflict_type": "POSSIBLE_SCREENSHOT_MEDIA",
                    "detail": "Image quality gate flagged possible screenshot or non-camera capture.",
                }
            )

    # 6. Severity trend & staleness calculation
    created_utc = _ensure_utc(incident.created_at)
    updated_utc = _ensure_utc(incident.updated_at)
    age_minutes = round((now - created_utc).total_seconds() / 60.0, 1)
    since_update_minutes = round((now - updated_utc).total_seconds() / 60.0, 1)
    sla_target = ward.sla_target_minutes if ward else 40
    is_unacknowledged_overdue = (
        incident.status in {"REPORTED", "UNDER_REVIEW"} and age_minutes > float(sla_target)
    )
    is_stale_incident = since_update_minutes > 120.0 and incident.status not in {"RESOLVED", "CLOSED", "REJECTED"}

    severity_events = [e for e in events if "override" in e.event_type.lower() or "severity" in e.title.lower()]
    severity_trend = "human_adjusted" if severity_events else ("multi_report_corroborated" if len(reports) >= 2 else "single_observation")

    return {
        "incident_id": str(incident.id),
        "reference_code": incident.reference_code,
        "evaluated_at": now.isoformat(),
        "epistemic_boundaries": {
            "observed_timeline": "OBSERVED",
            "historical_context": "HISTORICAL (Not active ground truth)",
            "rainfall_actual": "OBSERVED_OR_NWP_ANALYSIS",
            "rainfall_forecast": "FORECAST (Not confirmed rainfall)",
        },
        "observed_timeline": {
            "age_minutes": age_minutes,
            "minutes_since_last_update": since_update_minutes,
            "linked_report_count": len(reports),
            "event_count": len(events),
            "severity_trend": severity_trend,
            "repeated_nearby_incidents_300m": nearby_recent,
            "events": [
                {
                    "id": str(ev.id),
                    "event_type": ev.event_type,
                    "title": ev.title,
                    "actor_role": ev.actor_role,
                    "timestamp": _ensure_utc(ev.created_at).isoformat(),
                }
                for ev in events[-12:]
            ],
        },
        "historical_context": {
            "epistemic_label": "HISTORICAL",
            "note": "Historical corridor markers represent reference demonstration context, never active inundation proof.",
            "nearby_hotspots": nearby_hotspots,
        },
        "rainfall_correlation": {
            "actual_observations_24h": actual_rain_samples[:8],
            "forecast_advisories": forecast_rain_samples[:6],
            "stale_observations_detected": stale_obs_count,
            "unavailable_reason": (
                None
                if actual_rain_samples or forecast_rain_samples
                else "Unavailable — no synced Open-Meteo or KSNDMC gauge observations within 20km in the last 24h."
            ),
        },
        "conflicting_evidence": {
            "has_conflicts": len(conflicts) > 0,
            "conflicts": conflicts,
        },
        "staleness": {
            "ward_sla_target_minutes": sla_target,
            "is_unacknowledged_overdue": is_unacknowledged_overdue,
            "is_stale_incident": is_stale_incident,
            "unavailable_external_telemetry": [s["code"] for s in disconnected_or_stale],
        },
    }
