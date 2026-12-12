"""
Part 3: CrowdCorroborationService.
Groups proximal citizen reports into unified incidents while preserving every original report,
detects same-account or identical-media duplicate uploads across accounts, and outputs:
- SINGLE_REPORT
- INDEPENDENT_CORROBORATION
- STRONG_CORROBORATION
- AUTHORITY_VERIFIED
- CONFLICTING_EVIDENCE
Never suppresses urgent life-safety reports while waiting for corroboration.
"""
from datetime import datetime, timezone
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.intelligence.duplicates.image_similarity import compute_dhash, perceptual_similarity
from app.models import (
    CitizenReport,
    CrowdCorroborationRecord,
    Incident,
    IncidentReport,
    MediaAsset,
)
from app.services.incident_service import haversine_meters

CORROBORATION_LEVELS: tuple[str, ...] = (
    "SINGLE_REPORT",
    "INDEPENDENT_CORROBORATION",
    "STRONG_CORROBORATION",
    "AUTHORITY_VERIFIED",
    "CONFLICTING_EVIDENCE",
)


class CrowdCorroborationService:
    DEFAULT_RADIUS_METERS = 250.0
    DEFAULT_WINDOW_MINUTES = 120

    def evaluate_for_incident(
        self,
        db: Session,
        *,
        incident: Incident,
        radius_meters: float = DEFAULT_RADIUS_METERS,
        time_window_minutes: int = DEFAULT_WINDOW_MINUTES,
    ) -> CrowdCorroborationRecord:
        now = datetime.now(timezone.utc)
        links = db.scalars(select(IncidentReport).where(IncidentReport.incident_id == incident.id)).all()
        linked_rep_ids = {l.report_id for l in links}

        # Also inspect nearby reports inside configurable spatiotemporal window not yet merged
        inc_time = incident.created_at if incident.created_at.tzinfo else incident.created_at.replace(tzinfo=timezone.utc)
        all_reports = db.scalars(
            select(CitizenReport)
            .where(CitizenReport.deleted_at.is_(None))
            .order_by(desc(CitizenReport.reported_at))
            .limit(120)
        ).all()

        clustered_reports: list[CitizenReport] = []
        for rep in all_reports:
            if rep.id in linked_rep_ids:
                clustered_reports.append(rep)
                continue
            r_time = rep.reported_at if rep.reported_at.tzinfo else rep.reported_at.replace(tzinfo=timezone.utc)
            delta_min = abs((r_time - inc_time).total_seconds()) / 60.0
            dist_m = haversine_meters(incident.latitude, incident.longitude, rep.latitude, rep.longitude)
            if dist_m <= radius_meters and delta_min <= time_window_minutes and rep.category == incident.category:
                clustered_reports.append(rep)

        if not clustered_reports:
            clustered_reports = []

        rep_ids = [r.id for r in clustered_reports]
        assets = (
            db.scalars(select(MediaAsset).where(MediaAsset.report_id.in_(rep_ids))).all()
            if rep_ids
            else []
        )

        # Count genuinely independent witnesses vs same-account repeats & duplicate media across accounts
        unique_accounts: set[str] = set()
        account_counts: dict[str, int] = {}
        for r in clustered_reports:
            acct = str(r.reporter_user_id) if r.reporter_user_id else f"anon:{r.reporter_display_name}"
            unique_accounts.add(acct)
            account_counts[acct] = account_counts.get(acct, 0) + 1

        same_account_repeats = sum(max(0, c - 1) for c in account_counts.values())

        seen_hashes: set[str] = set()
        seen_dhashes: list[int] = []
        dup_media_repeats = 0
        for a in assets:
            if a.evidence_sha256:
                if a.evidence_sha256 in seen_hashes:
                    dup_media_repeats += 1
                    continue
                seen_hashes.add(a.evidence_sha256)
            if a.dhash_hex:
                try:
                    dh = int(a.dhash_hex, 16)
                    if any(perceptual_similarity(dh, prev) >= 0.90 for prev in seen_dhashes):
                        dup_media_repeats += 1
                        continue
                    seen_dhashes.append(dh)
                except ValueError:
                    pass

        suspicious_repeats = same_account_repeats + dup_media_repeats
        categories = {r.category for r in clustered_reports}
        notes: list[str] = []

        if suspicious_repeats > 0:
            notes.append(
                f"Detected {same_account_repeats} same-account repeat(s) and {dup_media_repeats} reused/near-duplicate media item(s); NOT counted as independent witnesses."
            )

        effective_witnesses = max(1 if clustered_reports else 0, len(unique_accounts) - dup_media_repeats)

        if incident.status in {"VERIFIED", "ASSIGNED", "RESPONSE_IN_PROGRESS", "RESOLVED", "CLOSED"}:
            level = "AUTHORITY_VERIFIED"
            boost = 0.25
            notes.append("Human operator verified incident status.")
        elif len(categories) > 1:
            level = "CONFLICTING_EVIDENCE"
            boost = 0.0
            notes.append(f"Reports cite conflicting categories ({', '.join(sorted(categories))}); operator triage required.")
        elif effective_witnesses >= 3:
            level = "STRONG_CORROBORATION"
            boost = 0.20
            notes.append(f"{effective_witnesses} distinct reporters & media signatures align within {int(radius_meters)}m.")
        elif effective_witnesses >= 2:
            level = "INDEPENDENT_CORROBORATION"
            boost = 0.12
            notes.append(f"{effective_witnesses} independent reporters align within {int(radius_meters)}m.")
        else:
            level = "SINGLE_REPORT"
            boost = 0.0
            notes.append(
                "Single-source submission; urgent life-safety cues remain elevated immediately without waiting for crowd confirmation."
            )

        rec = CrowdCorroborationRecord(
            incident_id=incident.id,
            corroboration_level=level,
            linked_report_count=max(1, len(clustered_reports)),
            unique_reporter_count=max(1, effective_witnesses),
            unique_media_digest_count=len(seen_hashes),
            suspicious_repeat_count=suspicious_repeats,
            confidence_boost=boost,
            spatial_window_meters=radius_meters,
            time_window_minutes=time_window_minutes,
            notes_json=notes,
            evaluated_at=now,
        )
        db.add(rec)
        db.flush()
        return rec

    def attach_proximal_report_or_cluster(
        self,
        db: Session,
        *,
        new_report: CitizenReport,
        radius_meters: float = DEFAULT_RADIUS_METERS,
        time_window_minutes: int = DEFAULT_WINDOW_MINUTES,
    ) -> Incident | None:
        """
        Check if an open existing Incident within configurable window matches category/location
        to prevent creating duplicate incidents for the exact same active flooded street.
        """
        rep_time = new_report.reported_at if new_report.reported_at.tzinfo else new_report.reported_at.replace(tzinfo=timezone.utc)
        candidates = db.scalars(
            select(Incident)
            .where(
                Incident.deleted_at.is_(None),
                Incident.status.in_(["REPORTED", "UNDER_REVIEW", "VERIFIED", "ASSIGNED", "RESPONSE_IN_PROGRESS"]),
                Incident.category == new_report.category,
            )
            .order_by(desc(Incident.created_at))
            .limit(40)
        ).all()

        for inc in candidates:
            inc_time = inc.created_at if inc.created_at.tzinfo else inc.created_at.replace(tzinfo=timezone.utc)
            delta_min = abs((rep_time - inc_time).total_seconds()) / 60.0
            dist_m = haversine_meters(new_report.latitude, new_report.longitude, inc.latitude, inc.longitude)
            if dist_m <= radius_meters and delta_min <= time_window_minutes:
                return inc
        return None


crowd_corroboration_service = CrowdCorroborationService()
