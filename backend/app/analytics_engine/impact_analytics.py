"""
FLOODGUARD Phase 19 Impact, Response Performance, Rainfall Trend & Preventive Planning Engine.
All metrics carry explicit denominator definitions, UTC timestamps, data-quality checks,
and strict epistemic boundaries (never equating report volume with flood frequency or correlation with causation).
"""
import csv
from datetime import datetime, timedelta, timezone
from io import StringIO
from statistics import median
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models import (
    Assignment,
    AuditLog,
    CitizenReport,
    DataSource,
    Department,
    GeospatialFeature,
    HistoricalHotspot,
    Incident,
    IncidentReport,
    NormalizedObservation,
    ResponseEvent,
    User,
    Ward,
)
from app.operations.eoc_engine import list_eoc_tasks
from app.services.incident_service import haversine_meters

VERIFIED_STATES = {"VERIFIED", "ASSIGNED", "RESPONSE_IN_PROGRESS", "RESOLVED", "CLOSED", "REOPENED"}


def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def compute_city_situation_analytics(
    db: Session,
    *,
    ward_id: uuid.UUID | None = None,
    category: str | None = None,
    severity: str | None = None,
    status_filter: str | None = None,
    department_code: str | None = None,
    start_at: datetime | None = None,
    end_at: datetime | None = None,
    compare_previous_days: int = 7,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    end_utc = _utc(end_at) if end_at else now
    start_utc = _utc(start_at) if start_at else (end_utc - timedelta(days=compare_previous_days))

    all_incidents = db.scalars(select(Incident).where(Incident.deleted_at.is_(None))).all()
    all_reports = db.scalars(select(CitizenReport).where(CitizenReport.deleted_at.is_(None))).all()
    links = db.scalars(select(IncidentReport)).all()
    sources = db.scalars(select(DataSource)).all()

    def matches(inc: Incident, lo: datetime | None = None, hi: datetime | None = None) -> bool:
        if ward_id and inc.ward_id != ward_id:
            return False
        if category and inc.category != category:
            return False
        if severity and inc.severity != severity:
            return False
        if status_filter and inc.status != status_filter:
            return False
        if department_code and inc.recommended_department_code != department_code:
            return False
        ct = _utc(inc.created_at)
        if lo and ct < lo:
            return False
        if hi and ct > hi:
            return False
        return True

    filtered = [i for i in all_incidents if matches(i, start_at if start_at else None, end_at if end_at else None)]
    prev_lo = start_utc - (end_utc - start_utc)
    prev_hi = start_utc
    current_win = [i for i in all_incidents if matches(i, start_utc, end_utc)]
    previous_win = [i for i in all_incidents if matches(i, prev_lo, prev_hi)]

    inc_ids = {i.id for i in filtered}
    linked_rep_ids = {l.report_id for l in links if l.incident_id in inc_ids}
    filtered_reports = [r for r in all_reports if r.id in linked_rep_ids] if (ward_id or category or severity or status_filter or department_code) else all_reports

    verified = [i for i in filtered if i.status in VERIFIED_STATES]
    unverified = [i for i in filtered if i.status not in VERIFIED_STATES and i.status != "REJECTED"]
    active = [i for i in filtered if i.status not in {"RESOLVED", "CLOSED", "REJECTED"}]
    resolved = [i for i in filtered if i.status in {"RESOLVED", "CLOSED"}]
    high_pri = [i for i in filtered if i.fpi_score >= 70 or i.severity in {"critical", "high"}]
    awaiting = [i for i in filtered if i.status in {"REPORTED", "UNDER_REVIEW"}]

    # Data quality audit signals (never hide missingness)
    missing_coord_reports = sum(
        1 for r in filtered_reports if r.latitude == 0.0 or r.longitude == 0.0 or abs(r.latitude) > 90 or abs(r.longitude) > 180
    )
    unmapped_ward_reports = sum(1 for r in filtered_reports if r.ward_id is None)
    stale_or_disconnected = sum(1 for s in sources if s.connection_state != "CONNECTED")
    duplicate_collapsed_reports = max(0, len(filtered_reports) - len(filtered))

    return {
        "generated_at": now.isoformat(),
        "epistemic_label": "MIXED_VERIFIED_AND_DEMO_RECORDS",
        "filters": {
            "ward_id": str(ward_id) if ward_id else None,
            "category": category,
            "severity": severity,
            "status": status_filter,
            "department_code": department_code,
            "window_start": start_utc.isoformat(),
            "window_end": end_utc.isoformat(),
        },
        "metric_definitions": {
            "total_citizen_reports": "Distinct raw non-deleted CitizenReport submissions (does NOT equal unique flood events).",
            "verified_incidents": "Incidents in VERIFIED/ASSIGNED/IN_PROGRESS/RESOLVED/CLOSED/REOPENED (strictly excludes UNDER_REVIEW).",
            "duplicate_collapsed_reports": "Excess citizen reports grouped into shared parent Incident clusters.",
        },
        "indicators": {
            "total_citizen_reports": len(filtered_reports),
            "total_incidents": len(filtered),
            "verified_incidents": len(verified),
            "unverified_incidents": len(unverified),
            "rejected_incidents": sum(1 for i in filtered if i.status == "REJECTED"),
            "active_incidents": len(active),
            "resolved_or_closed_incidents": len(resolved),
            "high_priority_incidents": len(high_pri),
            "awaiting_review_incidents": len(awaiting),
            "duplicate_collapsed_reports": duplicate_collapsed_reports,
        },
        "period_comparison": {
            "current_window_incidents": len(current_win),
            "previous_window_incidents": len(previous_win),
            "delta": len(current_win) - len(previous_win),
            "comparison_note": (
                "Previous window contains 0 records (likely initial synthetic/pilot period) — treat delta carefully."
                if len(previous_win) == 0
                else "Observed persisted record count delta across equal time windows (not controlled for user growth)."
            ),
        },
        "data_quality": {
            "missing_or_invalid_coordinate_reports": missing_coord_reports,
            "unmapped_ward_reports": unmapped_ward_reports,
            "stale_or_disconnected_sources": stale_or_disconnected,
            "total_registered_sources": len(sources),
            "unverified_share_pct": round((len(unverified) / max(1, len(filtered))) * 100.0, 1) if filtered else 0.0,
            "coverage_disclosure": "Demonstration records (`is_demo_data=true`) included where persisted.",
        },
    }


def compute_ward_flood_intelligence(db: Session, *, zone: str | None = None) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    wards = db.scalars(select(Ward)).all()
    if zone:
        wards = [w for w in wards if w.zone == zone]
    incidents = db.scalars(select(Incident).where(Incident.deleted_at.is_(None))).all()
    reports = db.scalars(select(CitizenReport).where(CitizenReport.deleted_at.is_(None))).all()
    hotspots = db.scalars(select(HistoricalHotspot)).all()
    features = db.scalars(select(GeospatialFeature)).all()
    poly_count = sum(1 for f in features if f.feature_type == "ward_boundary")

    ward_rows: list[dict[str, Any]] = []
    for w in wards:
        w_incs = [i for i in incidents if i.ward_id == w.id]
        w_reps = [r for r in reports if r.ward_id == w.id]
        ver_cnt = sum(1 for i in w_incs if i.status in VERIFIED_STATES)
        active_cnt = sum(1 for i in w_incs if i.status not in {"RESOLVED", "CLOSED", "REJECTED"})
        pop_10k = max(0.1, float(w.population_estimate) / 10000.0)
        hs_count = sum(1 for h in hotspots if h.ward_id == w.id)

        nearby_facilities = sum(
            1
            for f in features
            if f.feature_type in {"hospital", "school", "critical_facility"}
            and not f.is_restricted
            and (f.category or "").lower() not in {"substation", "power_grid"}
            and haversine_meters(w.latitude, w.longitude, f.latitude, f.longitude) <= 2000.0
        )

        ward_rows.append(
            {
                "ward_id": str(w.id),
                "ward_code": w.code,
                "ward_name": w.name,
                "zone": w.zone,
                "population_estimate": w.population_estimate,
                "elevation_meters": w.elevation_meters,
                "reported_incident_count": len(w_incs),
                "verified_incident_count": ver_cnt,
                "active_incident_count": active_cnt,
                "citizen_report_count": len(w_reps),
                "verified_density_per_10k_pop": round(ver_cnt / pop_10k, 2),
                "reported_density_per_10k_pop": round(len(w_incs) / pop_10k, 2),
                "historical_hotspot_markers": hs_count,
                "nearby_nonrestricted_facilities_2km": nearby_facilities,
                "drainage_bottleneck_score_demo": w.drainage_bottleneck_score,
                "coverage_mode": "OPEN_POLYGON_DATASET" if poly_count > 0 else "CENTROID_ANCHOR_ONLY",
            }
        )

    ward_rows.sort(key=lambda r: (r["verified_density_per_10k_pop"], r["verified_incident_count"]), reverse=True)
    return {
        "generated_at": now.isoformat(),
        "normalization_denominator": "Per 10,000 estimated ward residents (coarse census anchor — prevents ranking solely by raw report counts).",
        "data_coverage_disclosure": (
            "Ward polygon GeoJSON not fully loaded; spatial boundaries use verified demonstration ward centroids unless OpenCity layers present."
            if poly_count == 0
            else "Polygon boundary features active."
        ),
        "wards": ward_rows,
    }


def compute_response_performance_analytics(db: Session) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    incidents = db.scalars(select(Incident).where(Incident.deleted_at.is_(None))).all()
    events = db.scalars(select(ResponseEvent).order_by(ResponseEvent.created_at.asc())).all()
    assignments = db.scalars(select(Assignment).order_by(Assignment.assigned_at.asc())).all()
    tasks = list_eoc_tasks(db)

    events_by_inc: dict[uuid.UUID, list[ResponseEvent]] = {}
    for ev in events:
        events_by_inc.setdefault(ev.incident_id, []).append(ev)
    asn_by_inc: dict[uuid.UUID, list[Assignment]] = {}
    for a in assignments:
        asn_by_inc.setdefault(a.incident_id, []).append(a)

    report_to_review: list[float] = []
    verify_to_assign: list[float] = []
    assign_to_ack: list[float] = []
    to_resolution: list[float] = []
    missing_timestamp_gaps = 0
    reopened_count = 0
    unacknowledged_count = 0
    by_department: dict[str, dict[str, Any]] = {}

    for inc in incidents:
        if inc.status == "REOPENED":
            reopened_count += 1
        if inc.status in {"REPORTED", "UNDER_REVIEW"}:
            unacknowledged_count += 1

        dept_bucket = by_department.setdefault(
            inc.recommended_department_code,
            {"department_code": inc.recommended_department_code, "incident_count": 0, "resolved_count": 0, "active_assignments": 0},
        )
        dept_bucket["incident_count"] += 1
        if inc.status in {"RESOLVED", "CLOSED"}:
            dept_bucket["resolved_count"] += 1

        inc_evs = events_by_inc.get(inc.id, [])
        inc_asns = asn_by_inc.get(inc.id, [])
        dept_bucket["active_assignments"] += sum(1 for a in inc_asns if a.status == "active")

        created = _utc(inc.created_at)
        first_review = next((e for e in inc_evs if e.event_type in {"verified", "rejected", "department_acknowledged", "assigned"}), None)
        if first_review:
            report_to_review.append(max(0.0, (_utc(first_review.created_at) - created).total_seconds() / 60.0))
        else:
            missing_timestamp_gaps += 1

        ver_ev = next((e for e in inc_evs if e.event_type == "verified"), None)
        if ver_ev and inc_asns:
            delta_va = (_utc(inc_asns[0].assigned_at) - _utc(ver_ev.created_at)).total_seconds() / 60.0
            if delta_va >= 0:
                verify_to_assign.append(delta_va)

        ack_ev = next((e for e in inc_evs if e.event_type in {"department_acknowledged", "on_site", "in_progress"}), None)
        if inc_asns and ack_ev:
            delta_aa = (_utc(ack_ev.created_at) - _utc(inc_asns[0].assigned_at)).total_seconds() / 60.0
            if delta_aa >= 0:
                assign_to_ack.append(delta_aa)

        res_ev = next((e for e in inc_evs if e.event_type in {"resolved", "closed"}), None)
        if res_ev:
            to_resolution.append(max(0.0, (_utc(res_ev.created_at) - created).total_seconds() / 60.0))

    overdue_tasks = 0
    for t in tasks:
        if t.get("status") in {"OPEN", "ACKNOWLEDGED", "IN_PROGRESS"} and t.get("due_at"):
            try:
                if now > datetime.fromisoformat(t["due_at"]):
                    overdue_tasks += 1
            except Exception:
                pass

    def _stats(vals: list[float]) -> dict[str, Any]:
        if not vals:
            return {"sample_size": 0, "mean_minutes": None, "median_minutes": None}
        return {
            "sample_size": len(vals),
            "mean_minutes": round(sum(vals) / len(vals), 2),
            "median_minutes": round(float(median(vals)), 2),
        }

    return {
        "generated_at": now.isoformat(),
        "policy_disclosure": (
            "Elapsed UTC clock metrics represent internal operational workflow measurements — NOT official statutory service-level agreements (SLAs). "
            "Individual responder names and PII are omitted."
        ),
        "stage_metrics": {
            "report_to_first_review": _stats(report_to_review),
            "verification_to_assignment": _stats(verify_to_assign),
            "assignment_to_acknowledgement": _stats(assign_to_ack),
            "report_to_resolution": _stats(to_resolution),
        },
        "quality_and_backlog": {
            "unacknowledged_incidents": unacknowledged_count,
            "reopened_incident_rate_pct": round((reopened_count / max(1, len(incidents))) * 100.0, 2) if incidents else 0.0,
            "overdue_eoc_task_count": overdue_tasks,
            "overdue_eoc_task_rate_pct": round((overdue_tasks / max(1, len(tasks))) * 100.0, 2) if tasks else 0.0,
            "incidents_missing_review_timestamps": missing_timestamp_gaps,
        },
        "department_breakdown": list(by_department.values()),
    }


def compute_rainfall_flood_trends(db: Session, *, hours: int = 48) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=hours)
    rain_obs = db.scalars(
        select(NormalizedObservation)
        .where(
            NormalizedObservation.observation_kind == "actual_observation",
            NormalizedObservation.measurement_type.in_(["rain_mm", "precipitation_mm"]),
            NormalizedObservation.observation_time >= cutoff,
        )
        .order_by(NormalizedObservation.observation_time.asc())
    ).all()
    reports = db.scalars(
        select(CitizenReport).where(CitizenReport.deleted_at.is_(None), CitizenReport.reported_at >= cutoff)
    ).all()

    series_by_hour: dict[str, dict[str, Any]] = {}
    for o in rain_obs:
        bucket = _utc(o.observation_time).strftime("%Y-%m-%d %H:00 UTC")
        row = series_by_hour.setdefault(bucket, {"hour_utc": bucket, "rain_values_mm": [], "report_count": 0})
        row["rain_values_mm"].append(float(o.value))
    for r in reports:
        bucket = _utc(r.reported_at).strftime("%Y-%m-%d %H:00 UTC")
        row = series_by_hour.setdefault(bucket, {"hour_utc": bucket, "rain_values_mm": [], "report_count": 0})
        row["report_count"] += 1

    timeline = []
    for k in sorted(series_by_hour.keys()):
        rvals = series_by_hour[k]["rain_values_mm"]
        timeline.append(
            {
                "hour_utc": k,
                "mean_rain_mm": round(sum(rvals) / len(rvals), 2) if rvals else None,
                "rain_observations_count": len(rvals),
                "citizen_report_count": series_by_hour[k]["report_count"],
                "weather_data_status": "AVAILABLE_NWP" if rvals else "MISSING_WEATHER_OBSERVATION",
            }
        )

    return {
        "generated_at": now.isoformat(),
        "window_hours": hours,
        "scientific_disclosure": (
            "Co-plots Open-Meteo gridded weather observations alongside citizen timestamps purely for situational trend review. "
            "Co-occurrence does NOT establish statistical causation; daytime commuter volume alters reporting lag."
        ),
        "ksndmc_gauge_status": "NOT_CONNECTED",
        "timeline": timeline,
    }


def compute_preventive_planning_insights(db: Session) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    wards = {w.id: w for w in db.scalars(select(Ward)).all()}
    incidents = db.scalars(select(Incident).where(Incident.deleted_at.is_(None))).all()
    links = db.scalars(select(IncidentReport)).all()
    hotspots = db.scalars(select(HistoricalHotspot)).all()

    link_counts: dict[uuid.UUID, int] = {}
    for l in links:
        link_counts[l.incident_id] = link_counts.get(l.incident_id, 0) + 1

    corroborated_hotspots = []
    unverified_clusters_only = []
    for inc in incidents:
        w = wards.get(inc.ward_id)
        rep_c = link_counts.get(inc.id, 0)
        entry = {
            "reference_code": inc.reference_code,
            "ward_name": w.name if w else "Bengaluru",
            "category": inc.category,
            "status": inc.status,
            "linked_reports": rep_c,
            "recommended_investigation": (
                "Schedule field stormwater drain silt inspection & verify culvert cross-section before prescribing civil reconstruction."
            ),
        }
        if inc.status in VERIFIED_STATES and rep_c >= 2:
            corroborated_hotspots.append(entry)
        elif inc.status not in VERIFIED_STATES and rep_c >= 2:
            unverified_clusters_only.append(entry)

    return {
        "generated_at": now.isoformat(),
        "policy_notice": (
            "Recommendations highlight locations requiring engineering inspection, gauge coverage, or SWD GIS ingestion — "
            "never justify capital civil works from raw citizen complaint counts alone."
        ),
        "corroborated_repeat_locations": corroborated_hotspots,
        "unverified_reporting_clusters_not_hotspots": unverified_clusters_only,
        "synthetic_reference_hotspots_count": len(hotspots),
        "systemic_data_gaps": [
            "Missing authorized BBMP primary/secondary `.inp` conduit invert network across all wards.",
            "Missing KSNDMC 15-min telemetric rainfall gauge archive feeds.",
            "Official BBMP ward GIS polygons unavailable (centroid anchors active).",
        ],
    }


def compute_public_transparency_summary(db: Session) -> dict[str, Any]:
    """Unauthenticated public summary obeying strict PII omission & non-sensitive disclosures."""
    wards = compute_ward_flood_intelligence(db)
    return {
        "generated_at": wards["generated_at"],
        "epistemic_classification": "PUBLIC_AGGREGATED_DEMO_OR_VERIFIED",
        "privacy_guarantee": "Aggregated ward counts only — zero citizen phones, private home coordinates, or sensitive substation assets.",
        "data_coverage_disclosure": wards["data_coverage_disclosure"],
        "wards": [
            {
                "ward_code": w["ward_code"],
                "ward_name": w["ward_name"],
                "zone": w["zone"],
                "verified_incident_count": w["verified_incident_count"],
                "verified_density_per_10k_pop": w["verified_density_per_10k_pop"],
            }
            for w in wards["wards"]
        ],
    }


def export_analytics_csv(
    db: Session,
    *,
    dataset: str,
    actor: User,
) -> tuple[str, str]:
    now = datetime.now(timezone.utc)
    buf = StringIO()
    writer = csv.writer(buf)

    writer.writerow(["# FLOODGUARD Analytics Export (Sanitized — No PII)"])
    writer.writerow([f"# Dataset: {dataset}", f"GeneratedUTC: {now.isoformat()}", f"ExportedByRole: {actor.role.value}"])
    writer.writerow(["# Disclosure: Includes clearly labelled demonstration/synthetic records; metrics != official SLAs."])

    if dataset == "ward_summary":
        data = compute_ward_flood_intelligence(db)
        writer.writerow(["ward_code", "ward_name", "zone", "population_est", "verified_count", "reported_count", "verified_per_10k", "coverage_mode"])
        for r in data["wards"]:
            writer.writerow([r["ward_code"], r["ward_name"], r["zone"], r["population_estimate"], r["verified_incident_count"], r["reported_incident_count"], r["verified_density_per_10k_pop"], r["coverage_mode"]])
    elif dataset == "response_performance":
        perf = compute_response_performance_analytics(db)
        writer.writerow(["department_code", "incident_count", "resolved_count", "active_assignments"])
        for d in perf["department_breakdown"]:
            writer.writerow([d["department_code"], d["incident_count"], d["resolved_count"], d["active_assignments"]])
    elif dataset == "data_quality":
        city = compute_city_situation_analytics(db)
        writer.writerow(["indicator", "value"])
        for k, v in {**city["indicators"], **city["data_quality"]}.items():
            writer.writerow([k, v])
    else:
        raise ValueError(f"Unsupported export dataset '{dataset}'. Allowed: ward_summary, response_performance, data_quality.")

    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="ANALYTICS_EXPORTED",
            target_id=dataset,
            details=f"Operator exported sanitized CSV dataset '{dataset}'.",
        )
    )
    db.commit()
    filename = f"floodguard_{dataset}_{now.strftime('%Y%m%d_%H%M%S')}.csv"
    return filename, buf.getvalue()
