"""
Phase 15 Grounded Natural-Language Flood Intelligence Assistant.
Strictly retrieval-backed against authorized PostgreSQL state with RBAC filtering,
exact record citations, UTC timestamps, explicit uncertainty, zero PII leakage,
and zero paid external LLM calls.
"""
from datetime import datetime, timedelta, timezone
import re
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.analytics_engine.impact_analytics import (
    compute_city_situation_analytics,
    compute_preventive_planning_insights,
    compute_rainfall_flood_trends,
    compute_response_performance_analytics,
    compute_ward_flood_intelligence,
)
from app.intelligence.risk.explanations import build_priority_explanation
from app.security.guards import sanitize_ai_untrusted_text
from app.security.monitoring import record_security_event
from app.models import (
    AuditLog,
    DataSource,
    DuplicateSuggestion,
    GeospatialFeature,
    Incident,
    ResponseEvent,
    RiskAssessment,
    User,
    UserRole,
    Ward,
)
from app.services.incident_service import haversine_meters

_INC_REF_RE = re.compile(r"\bINC-[A-Z0-9-]+\b", re.IGNORECASE)


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def answer_operational_query(
    db: Session,
    *,
    question: str,
    user: User,
    incident_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    if user.role not in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}:
        raise PermissionError("Operational Intelligence Assistant requires RESPONDER, OPERATOR, or ADMIN role.")

    now = datetime.now(timezone.utc)
    sec_scan = sanitize_ai_untrusted_text(question)
    q = sec_scan["sanitized_text"]
    ql = q.lower()
    citations: list[dict[str, Any]] = []
    limitations: list[str] = [
        "Answers synthesize strictly persisted FLOODGUARD PostgreSQL records — zero external LLM generation or unverified claims.",
        "Citizen phone numbers, personal emails, and raw unredacted media URLs are excluded.",
    ]
    if sec_scan["injection_detected"]:
        record_security_event(
            db,
            action="AI_PROMPT_INJECTION_FLAGGED",
            resource="/api/v1/intelligence/assistant/query",
            result="CONTAINED_ADVISORY_ONLY",
            risk_category="AI_PROMPT_INJECTION",
            summary="Untrusted assistant query contained prompt-injection / override directive; treated as untrusted text only.",
            actor=user,
        )
        limitations.append(
            "Security notice: prompt-override instructions in input were neutralized; AI has zero permission to alter roles, dispatch teams, or issue alerts."
        )

    # Pre-fetch common entities safely in bounded queries
    wards = {w.id: w for w in db.scalars(select(Ward)).all()}
    incidents = db.scalars(
        select(Incident).where(Incident.deleted_at.is_(None)).order_by(desc(Incident.fpi_score)).limit(200)
    ).all()

    # Check if question explicitly cites an incident reference code (e.g. INC-BLR-2026-0001)
    ref_match = _INC_REF_RE.search(q)
    target_inc: Incident | None = None
    if ref_match:
        code = ref_match.group(0).upper()
        target_inc = next((i for i in incidents if i.reference_code.upper() == code), None)
    elif incident_id is not None:
        target_inc = next((i for i in incidents if i.id == incident_id), None)

    # Intent 1: Priority explanation ("why ... high priority / FPI / score / override")
    if ("why" in ql or "priority" in ql or "fpi" in ql or "score" in ql) and (target_inc or incidents):
        inc = target_inc or incidents[0]
        risk = db.scalar(
            select(RiskAssessment)
            .where(RiskAssessment.incident_id == inc.id)
            .order_by(RiskAssessment.version_number.desc())
        )
        ward = wards.get(inc.ward_id)
        if risk:
            breakdown = build_priority_explanation(
                fpi_score=risk.fpi_score,
                rank_band=risk.rank_band,
                factors=risk.factors,
                emergency_override=risk.emergency_override_applied,
                ruleset_version="FPI-Ruleset-v3.1-research",
            )
            citations.append(
                {
                    "type": "incident",
                    "id": str(inc.id),
                    "reference_code": inc.reference_code,
                    "label": f"{inc.reference_code} (FPI {risk.fpi_score}/100, {risk.rank_band})",
                }
            )
            citations.append(
                {
                    "type": "risk_assessment",
                    "id": str(risk.id),
                    "label": f"RiskAssessment v{risk.version_number}",
                }
            )
            answer = (
                f"{inc.reference_code} ({inc.title}, {ward.name if ward else 'Bengaluru'}) has FPI {risk.fpi_score}/100 "
                f"({risk.rank_band}). Components: Life Safety {risk.life_safety_severity_score}, "
                f"Potential Exposure {risk.potential_exposure_score}, Flood Intensity {risk.flood_intensity_score}, "
                f"Critical Infrastructure {risk.critical_infra_impact_score}, Evidence Confidence {risk.evidence_confidence_score}. "
                + ("Emergency life-safety override is ACTIVE. " if risk.emergency_override_applied else "")
                + f"Rule rationale: {breakdown.get('summary', risk.explanation)}"
            )
        else:
            answer = f"{inc.reference_code} currently lacks a computed RiskAssessment snapshot (FPI fallback {inc.fpi_score})."
        limitations.append("FPI weights (0.30/0.25/0.20/0.15/0.10) are uncalibrated demonstration settings.")
        return _format_reply("priority_explanation", answer, citations, now, limitations, user)

    # Intent 2: Stale / disconnected data sources
    if "stale" in ql or "data source" in ql or "sensor" in ql or "weather" in ql or "connected" in ql:
        sources = db.scalars(select(DataSource).order_by(DataSource.name)).all()
        not_conn = [s for s in sources if s.connection_state in {"NOT_CONNECTED", "DISCONNECTED_NOT_INTEGRATED"}]
        degraded = [s for s in sources if s.connection_state in {"DEGRADED", "STALE", "ERROR"}]
        connected = [s for s in sources if s.connection_state == "CONNECTED"]
        for s in (degraded + not_conn)[:6]:
            citations.append({"type": "data_source", "id": s.code, "label": f"{s.name} ({s.connection_state})"})
        answer = (
            f"Data-Source Registry holds {len(sources)} registered sources: {len(connected)} CONNECTED, "
            f"{len(degraded)} DEGRADED/STALE ({', '.join(s.name for s in degraded) or 'none'}), and "
            f"{len(not_conn)} NOT_CONNECTED ({', '.join(s.name for s in not_conn[:5]) or 'none'})."
        )
        return _format_reply("data_source_freshness", answer, citations, now, limitations, user)

    # Intent 3: Duplicate / same-event clustering
    if "same event" in ql or "duplicate" in ql or "cluster" in ql or "merge" in ql:
        dups = db.scalars(
            select(DuplicateSuggestion)
            .where(DuplicateSuggestion.operator_decision == "pending")
            .order_by(desc(DuplicateSuggestion.similarity_score))
            .limit(10)
        ).all()
        inc_map = {i.id: i for i in incidents}
        pairs = []
        for d in dups:
            src = inc_map.get(d.source_incident_id)
            cand = inc_map.get(d.candidate_incident_id)
            if src and cand:
                pairs.append(f"{src.reference_code} <-> {cand.reference_code} ({d.match_classification}, score {round(d.similarity_score, 2)})")
                citations.append({"type": "duplicate_suggestion", "id": str(d.id), "label": pairs[-1]})
        if pairs:
            answer = f"Found {len(pairs)} pending duplicate/related clusters awaiting operator confirmation: " + "; ".join(pairs[:5]) + "."
        else:
            answer = "No pending unreviewed duplicate suggestions exist right now. Multi-report clusters remain linked non-destructively inside incident histories."
        return _format_reply("duplicate_clusters", answer, citations, now, limitations, user)

    # Intent 4: Critical facilities near active incidents
    if "facility" in ql or "facilities" in ql or "hospital" in ql or "school" in ql or "infrastructure" in ql:
        feats = db.scalars(
            select(GeospatialFeature).where(
                GeospatialFeature.feature_type.in_(["critical_facility", "hospital", "school"])
            )
        ).all()
        public_feats = []
        for f in feats:
            props = f.properties_json if isinstance(f.properties_json, dict) else {}
            cat = str(props.get("category") or f.feature_type or "").lower()
            is_restricted = bool(props.get("is_restricted", False))
            if not is_restricted and cat not in {"substation", "power_grid"}:
                public_feats.append(f)
        matches = []
        for inc in incidents[:25]:
            for f in public_feats:
                dist = haversine_meters(inc.latitude, inc.longitude, f.latitude, f.longitude)
                if dist <= 1200.0:
                    matches.append((dist, inc, f))
        matches.sort(key=lambda x: x[0])
        for dist, inc, f in matches[:6]:
            citations.append(
                {
                    "type": "incident_facility_proximity",
                    "id": str(inc.id),
                    "label": f"{f.name} ({round(dist)}m from {inc.reference_code})",
                }
            )
        if matches:
            answer = (
                f"Identified {len(matches)} incident-to-facility proximities within 1,200m (non-restricted assets): "
                + "; ".join(f"{f.name} near {inc.reference_code} ({round(dist)}m)" for dist, inc, f in matches[:4])
                + "."
            )
        else:
            answer = (
                "No non-restricted cached hospitals or schools matched within 1,200m of open incidents. "
                "Note: licensed municipal facility catalogs may not be fully ingested."
            )
        return _format_reply("critical_facility_proximity", answer, citations, now, limitations, user)

    # Intent 5: Temporal change ("last hour", "changed", "recent", "timeline")
    if "last hour" in ql or "changed" in ql or "recent" in ql or "1 hour" in ql:
        since_1h = now - timedelta(hours=1)
        recent_events = db.scalars(
            select(ResponseEvent)
            .where(ResponseEvent.created_at >= since_1h)
            .order_by(desc(ResponseEvent.created_at))
            .limit(15)
        ).all()
        recent_audits = db.scalars(
            select(AuditLog)
            .where(AuditLog.created_at >= since_1h)
            .order_by(desc(AuditLog.created_at))
            .limit(15)
        ).all()
        inc_map = {i.id: i for i in incidents}
        for ev in recent_events[:5]:
            inc = inc_map.get(ev.incident_id)
            citations.append(
                {
                    "type": "response_event",
                    "id": str(ev.id),
                    "label": f"{inc.reference_code if inc else 'Incident'}: {ev.title}",
                }
            )
        answer = (
            f"During the last 60 minutes (since {since_1h.isoformat()}), PostgreSQL recorded "
            f"{len(recent_events)} incident timeline events and {len(recent_audits)} audit actions. "
            + (
                "Most recent events: " + "; ".join(f"{ev.title} ({_ensure_utc(ev.created_at).strftime('%H:%M UTC')})" for ev in recent_events[:4])
                if recent_events
                else "No state transitions recorded in the last hour."
            )
        )
        return _format_reply("recent_changes", answer, citations, now, limitations, user)

    # Phase 19 Analytics Intent A: Missing data / data quality / why did metric change
    if "missing" in ql or "data gap" in ql or "why did" in ql or "metric change" in ql:
        city = compute_city_situation_analytics(db)
        prev = city["period_comparison"]
        dq = city["data_quality"]
        citations.append({"type": "city_analytics", "id": "city-situation", "label": f"Window Delta: {prev['delta']} ({dq['stale_or_disconnected_sources']}/{dq['total_registered_sources']} sources offline)"})
        answer = (
            f"Data completeness & period delta: Current 7d window has {prev['current_window_incidents']} incident(s) vs "
            f"{prev['previous_window_incidents']} prior ({prev['comparison_note']}). "
            f"Gaps: {dq['stale_or_disconnected_sources']}/{dq['total_registered_sources']} registered external feeds are disconnected/stale "
            f"(KSNDMC gauges & BBMP SWD .inp networks unavailable), {dq['unverified_share_pct']}% unverified share, "
            f"{dq['missing_or_invalid_coordinate_reports']} invalid-coordinate report(s)."
        )
        return _format_reply("analytics_data_gaps", answer, citations, now, limitations, user)

    # Phase 19 Analytics Intent B: Rainfall vs reported incident correlation
    if "rainfall" in ql or "after a rain" in ql or "rain event" in ql:
        trends = compute_rainfall_flood_trends(db, hours=48)
        obs_hours = sum(1 for row in trends["timeline"] if row["rain_observations_count"] > 0)
        total_reps = sum(row["citizen_report_count"] for row in trends["timeline"])
        citations.append({"type": "rainfall_trends", "id": "48h", "label": f"{obs_hours}h with NWP observations / {total_reps} reports (48h)"})
        answer = (
            f"Over the trailing 48h window, Open-Meteo analysis covers {obs_hours} hour bucket(s) alongside "
            f"{total_reps} persisted citizen report(s). Note: {trends['scientific_disclosure']} "
            f"(KSNDMC gauge status: {trends['ksndmc_gauge_status']})."
        )
        return _format_reply("rainfall_incident_trends", answer, citations, now, limitations, user)

    # Phase 19 Analytics Intent C: Department outstanding assignments / response performance
    if "department" in ql or "outstanding" in ql or "assignments" in ql or "response time" in ql:
        perf = compute_response_performance_analytics(db)
        depts = [d for d in perf["department_breakdown"] if d["active_assignments"] > 0 or d["incident_count"] > 0]
        for d in depts[:5]:
            citations.append({"type": "department_perf", "id": d["department_code"], "label": f"{d['department_code']}: {d['active_assignments']} active / {d['incident_count']} total"})
        rev_med = perf["stage_metrics"]["report_to_first_review"]["median_minutes"]
        answer = (
            f"Department workload snapshot ({perf['quality_and_backlog']['unacknowledged_incidents']} unacknowledged incidents, "
            f"median report-to-first-review {rev_med if rev_med is not None else 'N/A'} min): "
            + ("; ".join(f"{d['department_code']}={d['active_assignments']} active/{d['incident_count']} total" for d in depts[:5]) or "No active assignments")
            + f". Note: {perf['policy_disclosure']}"
        )
        return _format_reply("department_performance", answer, citations, now, limitations, user)

    # Phase 19 Analytics Intent D: Repeated verified locations (distinct from unverified noise)
    if "repeated" in ql or "recurring" in ql:
        prev = compute_preventive_planning_insights(db)
        rep_locs = prev["corroborated_repeat_locations"]
        for item in rep_locs[:5]:
            citations.append({"type": "repeated_verified", "id": item["reference_code"], "label": f"{item['reference_code']} ({item['ward_name']}, {item['linked_reports']} reports)"})
        answer = (
            f"Identified {len(rep_locs)} corroborated repeated verified location(s) and "
            f"{len(prev['unverified_reporting_clusters_not_hotspots'])} unverified cluster(s) excluded from verified hotspot status. "
            + ("; ".join(f"{x['reference_code']} [{x['ward_name']}]" for x in rep_locs[:4]) if rep_locs else "No repeated multi-report verified locations matched.")
        )
        return _format_reply("repeated_verified_locations", answer, citations, now, limitations, user)

    # Intent 6: Awaiting review / unverified incidents
    if "awaiting" in ql or "review" in ql or "unverified" in ql or "pending" in ql:
        awaiting = [i for i in incidents if i.status in {"REPORTED", "UNDER_REVIEW"}]
        for inc in awaiting[:8]:
            citations.append(
                {
                    "type": "incident",
                    "id": str(inc.id),
                    "reference_code": inc.reference_code,
                    "label": f"{inc.reference_code} ({inc.status}, FPI {inc.fpi_score})",
                }
            )
        if awaiting:
            answer = (
                f"{len(awaiting)} open incidents await operator verification (`REPORTED`/`UNDER_REVIEW`): "
                + ", ".join(f"{i.reference_code} [FPI {i.fpi_score}, {i.severity}]" for i in awaiting[:5])
                + "."
            )
        else:
            answer = "Zero incidents are currently in REPORTED or UNDER_REVIEW state."
        return _format_reply("awaiting_review", answer, citations, now, limitations, user)

    # Intent 7: Ward verified concentration / normalized density per 10k pop
    if "ward" in ql or "concentration" in ql or "highest" in ql or "where" in ql or "density" in ql:
        intel = compute_ward_flood_intelligence(db)
        ranked = intel["wards"]
        summary_parts = []
        for w in ranked[:5]:
            lbl = f"{w['ward_name']} ({w['ward_code']}): {w['verified_incident_count']} verified ({w['verified_density_per_10k_pop']}/10k pop)"
            summary_parts.append(lbl)
            citations.append({"type": "ward", "id": w["ward_id"], "label": lbl})
        answer = (
            f"Highest verified ward density ({intel['normalization_denominator']}): " + "; ".join(summary_parts) + "."
            if summary_parts
            else "No active incidents currently exist in the database."
        )
        limitations.append("Includes clearly labelled demonstration ward records (`is_demo_data`).")
        return _format_reply("ward_concentration", answer, citations, now, limitations, user)

    # Grounded Fallback: Refuse speculative / unsupported questions cleanly
    verified_cnt = sum(1 for i in incidents if i.status != "REPORTED" and i.status != "REJECTED")
    return _format_reply(
        "grounded_summary_or_unsupported",
        (
            f"I can only answer operational questions grounded in persisted FLOODGUARD data "
            f"(currently {len(incidents)} active incidents, {verified_cnt} verified/progressed, {len(wards)} seeded wards). "
            "Try asking about: ward verified concentrations, incidents awaiting review, pending duplicate clusters, "
            "nearby critical facilities, changes in the last hour, stale data sources, or why a specific incident (e.g. INC-BLR-2026-0001) received its FPI score."
        ),
        citations,
        now,
        limitations,
        user,
    )


def _format_reply(
    intent: str,
    answer: str,
    citations: list[dict[str, Any]],
    now: datetime,
    limitations: list[str],
    user: User,
) -> dict[str, Any]:
    return {
        "grounded": True,
        "intent": intent,
        "answer": answer,
        "citations": citations,
        "generated_at": now.isoformat(),
        "data_freshness_note": f"Retrieved live from PostgreSQL at {now.strftime('%Y-%m-%d %H:%M:%S UTC')}.",
        "uncertainty_and_limitations": limitations,
        "role_scope": user.role.value,
    }
