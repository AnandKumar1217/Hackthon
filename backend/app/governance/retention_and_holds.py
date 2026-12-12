"""Granular Citizen Consent Controls, Retention Policy Evaluation, Legal Holds & Deletion Tracking."""
from datetime import datetime, timedelta, timezone
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models import (
    AuditLog,
    CitizenReport,
    DataRetentionPolicy,
    DeletionRequest,
    LegalHold,
    Notification,
    RefreshToken,
    User,
    UserConsent,
)

CONSENT_CATEGORIES: tuple[dict[str, Any], ...] = (
    {
        "consent_type": "essential_reporting",
        "title": "Flood Report & Triage Processing",
        "required_for_emergency_reporting": True,
        "description": "Allows operators to verify & respond to flood coordinates and photos you submit.",
    },
    {
        "consent_type": "emergency_location",
        "title": "GPS / Manual Pin Location Sharing",
        "required_for_emergency_reporting": True,
        "description": "Exact pin shared only with authorized responders; public maps generalize to ~300m.",
    },
    {
        "consent_type": "media_ai_processing",
        "title": "Automated AI Image Quality & Flood Classification",
        "required_for_emergency_reporting": False,
        "description": "Optional computer-vision triage support. Citizen photos are NEVER used to train models by default.",
    },
    {
        "consent_type": "optional_analytics_telemetry",
        "title": "Optional App Performance & UX Diagnostics",
        "required_for_emergency_reporting": False,
        "description": "Optional aggregated diagnostics; declining NEVER blocks emergency flood reporting.",
    },
)

DEFAULT_RETENTION_POLICIES: tuple[dict[str, Any], ...] = (
    {
        "policy_key": "citizen_reports_pii",
        "data_category": "Citizen Flood Reports (Display Name & Address Label)",
        "classification": "PERSONAL_DATA",
        "retention_days": 365,
        "anonymize_after_days": 180,
        "deletion_method": "Scrub reporter name & street address while retaining anonymous incident counts (unless LegalHold).",
        "owner_role": "ADMIN",
    },
    {
        "policy_key": "media_assets_raw",
        "data_category": "Uploaded Citizen Photos & Videos",
        "classification": "CONFIDENTIAL",
        "retention_days": 180,
        "anonymize_after_days": 30,
        "deletion_method": "EXIF stripped on ingest; binary deleted after 180d unless LegalHold; SHA-256 digest retained.",
        "owner_role": "OPERATOR",
    },
    {
        "policy_key": "citizen_user_accounts",
        "data_category": "Inactive Citizen Accounts & Refresh Tokens",
        "classification": "PERSONAL_DATA",
        "retention_days": 365,
        "anonymize_after_days": None,
        "deletion_method": "Deactivate account, revoke tokens & overwrite email/phone via anonymized UUID slug.",
        "owner_role": "ADMIN",
    },
    {
        "policy_key": "notifications_history",
        "data_category": "Citizen & Operator Notifications",
        "classification": "INTERNAL",
        "retention_days": 90,
        "anonymize_after_days": None,
        "deletion_method": "Purge expired advisory alerts after 90 days.",
        "owner_role": "OPERATOR",
    },
    {
        "policy_key": "audit_logs_security",
        "data_category": "Security, Media Access & Governance Audit Logs",
        "classification": "RESTRICTED",
        "retention_days": 365,
        "anonymize_after_days": None,
        "deletion_method": "Retain >=180 days (CERT-In alignment); archive or prune only outside active holds.",
        "owner_role": "ADMIN",
    },
    {
        "policy_key": "ai_assessments_ledger",
        "data_category": "AI Assessments, Model Versions & Human Overrides",
        "classification": "INTERNAL",
        "retention_days": 1095,
        "anonymize_after_days": None,
        "deletion_method": "Retain versioned audit history for algorithmic accountability.",
        "owner_role": "ADMIN",
    },
    {
        "policy_key": "external_provider_payloads",
        "data_category": "Weather, Satellite Metadata & Sensor Observations",
        "classification": "PUBLIC",
        "retention_days": 730,
        "anonymize_after_days": None,
        "deletion_method": "Archive historical meteorological trends per provider licence.",
        "owner_role": "OPERATOR",
    },
    {
        "policy_key": "exports_and_backups",
        "data_category": "Database Snapshots & Operator CSV/GPKG Exports",
        "classification": "RESTRICTED",
        "retention_days": 30,
        "anonymize_after_days": None,
        "deletion_method": "Rolling 30-day encrypted snapshot expiry; exports zero-PII by design.",
        "owner_role": "ADMIN",
    },
)


def ensure_retention_policies_seeded(db: Session) -> list[DataRetentionPolicy]:
    existing = {p.policy_key: p for p in db.scalars(select(DataRetentionPolicy)).all()}
    added = False
    for row in DEFAULT_RETENTION_POLICIES:
        if row["policy_key"] not in existing:
            db.add(DataRetentionPolicy(**row))
            added = True
    if added:
        db.commit()
    return db.scalars(select(DataRetentionPolicy).order_by(DataRetentionPolicy.policy_key)).all()


def get_user_granular_consents(db: Session, user: User) -> dict[str, Any]:
    rows = db.scalars(
        select(UserConsent).where(UserConsent.user_id == user.id).order_by(desc(UserConsent.granted_at))
    ).all()
    latest_by_type: dict[str, UserConsent] = {}
    for r in rows:
        if r.consent_type not in latest_by_type:
            latest_by_type[r.consent_type] = r

    items = []
    for meta in CONSENT_CATEGORIES:
        ctype = meta["consent_type"]
        rec = latest_by_type.get(ctype)
        items.append(
            {
                **meta,
                "granted": rec.granted if rec is not None else (True if ctype in {"essential_reporting", "emergency_location"} else False),
                "policy_version": rec.policy_version if rec else "v2.0-phase21",
                "recorded_at": rec.granted_at.isoformat() if rec else None,
            }
        )
    return {
        "user_id": str(user.id),
        "emergency_reporting_blocked_by_optional_decline": False,
        "consents": items,
    }


def record_granular_consent(
    db: Session,
    *,
    user: User,
    consent_type: str,
    granted: bool,
    policy_version: str = "v2.0-phase21",
    ip_address: str | None = None,
) -> dict[str, Any]:
    valid_types = {c["consent_type"] for c in CONSENT_CATEGORIES}
    if consent_type not in valid_types:
        raise ValueError(f"Unsupported consent_type '{consent_type}'. Allowed: {', '.join(sorted(valid_types))}.")

    rec = UserConsent(
        user_id=user.id,
        consent_type=consent_type,
        policy_version=policy_version,
        granted=granted,
        ip_address=ip_address,
    )
    db.add(rec)
    db.add(
        AuditLog(
            actor_user_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role.value,
            action="CONSENT_UPDATED" if granted else "CONSENT_WITHDRAWN",
            target_id=consent_type,
            details=f"User set consent '{consent_type}' -> granted={granted} ({policy_version}).",
        )
    )
    db.commit()
    return {
        "consent_type": consent_type,
        "granted": granted,
        "policy_version": policy_version,
        "recorded_at": rec.granted_at.isoformat(),
    }


def _has_active_legal_hold(db: Session, user_id: uuid.UUID, report_ids: list[uuid.UUID]) -> LegalHold | None:
    holds = db.scalars(select(LegalHold).where(LegalHold.is_active.is_(True))).all()
    target_strs = {str(user_id), *(str(rid) for rid in report_ids)}
    for h in holds:
        if h.target_id in target_strs:
            return h
    return None


def submit_tracked_deletion_request(db: Session, *, user: User, reason: str) -> dict[str, Any]:
    reports = db.scalars(select(CitizenReport).where(CitizenReport.reporter_user_id == user.id)).all()
    active_hold = _has_active_legal_hold(db, user.id, [r.id for r in reports])
    now = datetime.now(timezone.utc)

    if active_hold:
        req = DeletionRequest(
            user_id=user.id,
            requester_role=user.role.value,
            reason=reason.strip() or "User deletion request",
            status="HELD_LEGAL_INVESTIGATION",
            legal_hold_active=True,
            hold_reason=f"Blocked by active hold ({active_hold.target_type}:{active_hold.target_id}): {active_hold.reason}",
            records_anonymized_count=0,
            requested_at=now,
        )
        db.add(req)
        db.add(
            AuditLog(
                actor_user_id=user.id,
                actor_name=user.full_name,
                actor_role=user.role.value,
                action="DELETION_HELD_BY_LEGAL_HOLD",
                target_id=str(user.id),
                details=req.hold_reason or "Active legal/safety investigation hold.",
            )
        )
        db.commit()
        return {
            "request_id": str(req.id),
            "status": req.status,
            "legal_hold_active": True,
            "hold_reason": req.hold_reason,
            "records_anonymized_count": 0,
        }

    req = DeletionRequest(
        user_id=user.id,
        requester_role=user.role.value,
        reason=reason.strip() or "User self-service deletion request",
        status="PENDING_REVIEW",
        legal_hold_active=False,
        requested_at=now,
    )
    db.add(req)
    db.add(
        AuditLog(
            actor_user_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role.value,
            action="DELETION_REQUEST_SUBMITTED",
            target_id=str(req.id),
            details="Tracked citizen deletion request registered for governance review.",
        )
    )
    db.commit()
    return {
        "request_id": str(req.id),
        "status": req.status,
        "legal_hold_active": False,
        "hold_reason": None,
        "records_anonymized_count": 0,
    }


def execute_deletion_request_review(
    db: Session,
    *,
    request_id: uuid.UUID,
    approve: bool,
    reviewer: User,
) -> dict[str, Any]:
    req = db.get(DeletionRequest, request_id)
    if not req:
        raise ValueError("Deletion request not found.")
    now = datetime.now(timezone.utc)
    target_user = db.get(User, req.user_id)
    reports = db.scalars(select(CitizenReport).where(CitizenReport.reporter_user_id == req.user_id)).all()
    hold = _has_active_legal_hold(db, req.user_id, [r.id for r in reports])

    if hold and approve:
        req.status = "HELD_LEGAL_INVESTIGATION"
        req.legal_hold_active = True
        req.hold_reason = f"Safety/legal hold active: {hold.reason}"
        req.reviewed_at = now
        req.reviewed_by_name = reviewer.full_name
        db.commit()
        raise ValueError(f"Cannot erase while legal/safety hold is active: {hold.reason}")

    if not approve:
        req.status = "REJECTED"
        req.reviewed_at = now
        req.reviewed_by_name = reviewer.full_name
        db.commit()
        return {"request_id": str(req.id), "status": req.status}

    scrubbed = 0
    for rt in db.scalars(select(RefreshToken).where(RefreshToken.user_id == req.user_id)).all():
        rt.revoked_at = now
    for c in db.scalars(select(UserConsent).where(UserConsent.user_id == req.user_id)).all():
        c.granted = False
    for rep in reports:
        rep.reporter_display_name = "Anonymized Reporter"
        rep.address_label = "Redacted Street Details"
        scrubbed += 1
    if target_user and target_user.role.value == "CITIZEN":
        target_user.email = f"erased-{str(target_user.id)[:8]}@anonymized.local"
        target_user.phone = None
        target_user.full_name = "Anonymized Citizen"
        target_user.is_active = False
        scrubbed += 1

    req.status = "COMPLETED"
    req.records_anonymized_count = scrubbed
    req.reviewed_at = now
    req.reviewed_by_name = reviewer.full_name
    db.add(
        AuditLog(
            actor_user_id=reviewer.id,
            actor_name=reviewer.full_name,
            actor_role=reviewer.role.value,
            action="DELETION_REQUEST_COMPLETED",
            target_id=str(req.id),
            details=f"Completed governed erasure/anonymization ({scrubbed} records scrubbed).",
        )
    )
    db.commit()
    return {"request_id": str(req.id), "status": req.status, "records_anonymized_count": scrubbed}


def evaluate_retention_policies(
    db: Session,
    *,
    dry_run: bool = True,
    actor: User,
) -> dict[str, Any]:
    """Evaluate persisted rows against configured retention windows while honoring active LegalHolds."""
    policies = ensure_retention_policies_seeded(db)
    now = datetime.now(timezone.utc)
    active_holds = db.scalars(select(LegalHold).where(LegalHold.is_active.is_(True))).all()
    held_ids = {h.target_id for h in active_holds}

    rep_policy = next((p for p in policies if p.policy_key == "citizen_reports_pii"), None)
    rep_cutoff = now - timedelta(days=rep_policy.anonymize_after_days or 180) if rep_policy else now - timedelta(days=180)
    expired_reports = db.scalars(
        select(CitizenReport).where(
            CitizenReport.reported_at < rep_cutoff,
            CitizenReport.reporter_display_name != "Anonymized Reporter",
        )
    ).all()
    eligible_reports = [
        r for r in expired_reports
        if str(r.id) not in held_ids and (not r.reporter_user_id or str(r.reporter_user_id) not in held_ids)
    ]
    held_skipped = len(expired_reports) - len(eligible_reports)

    notif_policy = next((p for p in policies if p.policy_key == "notifications_history"), None)
    notif_cutoff = now - timedelta(days=notif_policy.retention_days if notif_policy else 90)
    expired_notifs = db.scalars(select(Notification).where(Notification.created_at < notif_cutoff)).all()

    if not dry_run:
        for r in eligible_reports:
            r.reporter_display_name = "Anonymized Reporter"
            r.address_label = "Redacted After Retention Window"
        for n in expired_notifs:
            db.delete(n)
        for p in policies:
            p.last_evaluated_at = now
        db.add(
            AuditLog(
                actor_user_id=actor.id,
                actor_name=actor.full_name,
                actor_role=actor.role.value,
                action="RETENTION_POLICY_EXECUTED",
                target_id="global_retention",
                details=(
                    f"Retention execution: anonymized {len(eligible_reports)} aged reports, "
                    f"skipped {held_skipped} held records, purged {len(expired_notifs)} expired alerts."
                ),
            )
        )
        db.commit()

    return {
        "evaluated_at": now.isoformat(),
        "dry_run": dry_run,
        "active_legal_holds_count": len(active_holds),
        "reports_eligible_for_anonymization": len(eligible_reports),
        "reports_protected_by_legal_hold": held_skipped,
        "notifications_eligible_for_purge": len(expired_notifs),
    }
