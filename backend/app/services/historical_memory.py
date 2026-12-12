"""
Phase 11 Historical Flood Memory Service.
Computes longitudinal ward recurrence, separated reported vs verified counts,
operator acknowledgement/resolution SLA durations, and recurring hotspot linkage.
"""
from datetime import datetime, timezone
from statistics import median
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Assignment,
    CitizenReport,
    HistoricalHotspot,
    Incident,
    ResponseEvent,
    Ward,
)

VERIFIED_LIFECYCLE = {"VERIFIED", "ASSIGNED", "RESPONSE_IN_PROGRESS", "RESOLVED", "CLOSED", "REOPENED"}


def compute_historical_flood_memory(db: Session) -> dict[str, Any]:
    wards = db.scalars(select(Ward)).all()
    incidents = db.scalars(select(Incident)).all()
    reports = db.scalars(select(CitizenReport)).all()
    hotspots = db.scalars(select(HistoricalHotspot)).all()
    events = db.scalars(select(ResponseEvent).order_by(ResponseEvent.created_at.asc())).all()
    assignments = db.scalars(select(Assignment)).all()

    events_by_inc: dict[Any, list[ResponseEvent]] = {}
    for ev in events:
        events_by_inc.setdefault(ev.incident_id, []).append(ev)

    ack_durations_mins: list[float] = []
    resolve_durations_mins: list[float] = []
    category_counts: dict[str, int] = {}

    for inc in incidents:
        category_counts[inc.category] = category_counts.get(inc.category, 0) + 1
        inc_events = events_by_inc.get(inc.id, [])
        verified_ev = next(
            (e for e in inc_events if e.event_type in {"verified", "assigned", "acknowledged"}), None
        )
        if verified_ev and verified_ev.created_at >= inc.created_at:
            ack_durations_mins.append(
                round((verified_ev.created_at - inc.created_at).total_seconds() / 60.0, 1)
            )
        resolved_ev = next(
            (e for e in inc_events if e.event_type in {"resolved", "closed"}), None
        )
        if resolved_ev and resolved_ev.created_at >= inc.created_at:
            resolve_durations_mins.append(
                round((resolved_ev.created_at - inc.created_at).total_seconds() / 60.0, 1)
            )

    hs_by_ward: dict[Any, list[HistoricalHotspot]] = {}
    for hs in hotspots:
        hs_by_ward.setdefault(hs.ward_id, []).append(hs)

    ward_summaries = []
    for w in wards:
        w_incs = [i for i in incidents if i.ward_id == w.id]
        w_reps = [r for r in reports if r.ward_id == w.id]
        verified_cnt = sum(1 for i in w_incs if i.status in VERIFIED_LIFECYCLE)
        unverified_cnt = len(w_incs) - verified_cnt
        resolved_cnt = sum(1 for i in w_incs if i.status in {"RESOLVED", "CLOSED"})
        w_hotspots = hs_by_ward.get(w.id, [])
        historic_5y = sum(h.events_last_5_years for h in w_hotspots)

        ward_summaries.append(
            {
                "ward_id": str(w.id),
                "ward_code": w.code,
                "ward_name": w.name,
                "zone": w.zone,
                "reported_incident_count": len(w_incs),
                "verified_incident_count": verified_cnt,
                "unverified_incident_count": unverified_cnt,
                "resolved_incident_count": resolved_cnt,
                "citizen_submission_count": len(w_reps),
                "historical_5yr_hotspot_events": historic_5y,
                "hotspot_names": [h.name for h in w_hotspots],
                "recurrence_flag": historic_5y >= 10 or len(w_incs) >= 2,
                "sla_target_minutes": w.sla_target_minutes,
                "drainage_bottleneck_score": w.drainage_bottleneck_score,
                "provenance_note": "Separates raw reported count from operator-verified incidents; synthetic demo baseline included where labelled.",
            }
        )

    ward_summaries.sort(
        key=lambda item: (item["historical_5yr_hotspot_events"] + item["verified_incident_count"] * 3),
        reverse=True,
    )

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "epistemic_classification": "HISTORICAL",
        "provenance_disclosure": (
            "Aggregates persisted FLOODGUARD incident logs, response timelines, and synthetic 5-year Bengaluru hotspot references. "
            "Historical reports and verified incidents are tracked in separate counters."
        ),
        "totals": {
            "total_citizen_reports": len(reports),
            "total_incidents": len(incidents),
            "verified_incidents": sum(1 for i in incidents if i.status in VERIFIED_LIFECYCLE),
            "unverified_incidents": sum(1 for i in incidents if i.status not in VERIFIED_LIFECYCLE),
            "resolved_or_closed_incidents": sum(1 for i in incidents if i.status in {"RESOLVED", "CLOSED"}),
            "historical_hotspots_catalogued": len(hotspots),
            "total_team_assignments": len(assignments),
        },
        "response_duration_metrics": {
            "sample_ack_count": len(ack_durations_mins),
            "mean_ack_minutes": round(sum(ack_durations_mins) / len(ack_durations_mins), 1) if ack_durations_mins else None,
            "median_ack_minutes": round(float(median(ack_durations_mins)), 1) if ack_durations_mins else None,
            "sample_resolve_count": len(resolve_durations_mins),
            "mean_resolve_minutes": round(sum(resolve_durations_mins) / len(resolve_durations_mins), 1) if resolve_durations_mins else None,
            "median_resolve_minutes": round(float(median(resolve_durations_mins)), 1) if resolve_durations_mins else None,
        },
        "category_breakdown": category_counts,
        "ward_summaries": ward_summaries,
        "recurring_hotspots": [
            {
                "id": str(h.id),
                "name": h.name,
                "events_last_5_years": h.events_last_5_years,
                "avg_depth_cm_reference": h.avg_peak_depth_cm,
                "risk_tier": h.risk_tier,
                "primary_cause": h.primary_cause,
                "mitigation_plan": h.recommended_mitigation,
                "epistemic_label": "HISTORICAL_DEMO_REFERENCE",
            }
            for h in hotspots
        ],
    }
