"""
Phase 25 Pilot Feedback & Issue Triage Registry (Section 12).
Pre-populated strictly with explicitly labelled SYNTHETIC_DEMO_FEEDBACK items;
supports creating and triaging validation issues during controlled dry-runs.
"""
from datetime import datetime, timezone
from threading import Lock
from typing import Any
import uuid

from sqlalchemy.orm import Session

from app.core.logging import sanitize_log_text
from app.models import AuditLog, User

FEEDBACK_CATEGORIES: tuple[str, ...] = (
    "CITIZEN_REPORTING",
    "MAP_INACCURACY",
    "INCIDENT_CATEGORIZATION",
    "AI_EXPLANATION_CONFUSION",
    "AUTHORITY_WORKFLOW",
    "NOTIFICATION_ISSUE",
    "ACCESSIBILITY",
    "PERFORMANCE",
)

_SEEDED_SYNTHETIC_FEEDBACK: list[dict[str, Any]] = [
    {
        "id": "fb-sim-001",
        "category": "ACCESSIBILITY",
        "severity": "medium",
        "title": "[SYNTHETIC] FloodMapScreen filter chips show English labels even in Kannada mode",
        "reproduction_steps": "Switch language to Kannada in Profile, navigate to Flood Map tab, inspect All Severities and Accessible List chips.",
        "owner_role": "Frontend UX Lead",
        "status": "OPEN",
        "is_synthetic_baseline": True,
        "created_at": "2026-12-09T10:00:00+00:00",
    },
    {
        "id": "fb-sim-002",
        "category": "AI_EXPLANATION_CONFUSION",
        "severity": "low",
        "title": "[SYNTHETIC] Non-technical responders ask whether Water Coverage % means physical depth in cm",
        "reproduction_steps": "Open AI Intelligence Assessment panel on incident detail screen.",
        "owner_role": "Product / AI Explainability Lead",
        "status": "FIXED",
        "is_synthetic_baseline": True,
        "created_at": "2026-12-09T10:05:00+00:00",
    },
]

_lock = Lock()
_feedback_items: list[dict[str, Any]] = [dict(item) for item in _SEEDED_SYNTHETIC_FEEDBACK]


def list_pilot_feedback() -> list[dict[str, Any]]:
    with _lock:
        return [dict(item) for item in _feedback_items]


def submit_pilot_feedback(
    db: Session,
    *,
    category: str,
    severity: str,
    title: str,
    reproduction_steps: str,
    actor: User,
) -> dict[str, Any]:
    if category not in FEEDBACK_CATEGORIES:
        raise ValueError(f"Unsupported category '{category}'.")
    item = {
        "id": f"fb-{uuid.uuid4().hex[:8]}",
        "category": category,
        "severity": severity,
        "title": sanitize_log_text(title.strip())[:160],
        "reproduction_steps": sanitize_log_text(reproduction_steps.strip())[:600],
        "owner_role": "Pilot Triage Lead",
        "status": "OPEN",
        "submitted_by_role": actor.role.value,
        "is_synthetic_baseline": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    with _lock:
        _feedback_items.insert(0, item)
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="FIELD_PILOT_FEEDBACK_LOGGED",
            target_id=item["id"],
            details=f"[{category}|{severity}] {item['title']}",
        )
    )
    db.commit()
    return dict(item)


def update_pilot_feedback_status(
    db: Session,
    *,
    feedback_id: str,
    new_status: str,
    actor: User,
) -> dict[str, Any] | None:
    if new_status not in {"OPEN", "IN_TRIAGE", "FIXED", "WONT_FIX"}:
        raise ValueError("Status must be OPEN, IN_TRIAGE, FIXED, or WONT_FIX.")
    updated = None
    with _lock:
        for item in _feedback_items:
            if item["id"] == feedback_id:
                item["status"] = new_status
                updated = dict(item)
                break
    if updated:
        db.add(
            AuditLog(
                actor_user_id=actor.id,
                actor_name=actor.full_name,
                actor_role=actor.role.value,
                action="FIELD_PILOT_FEEDBACK_UPDATED",
                target_id=feedback_id,
                details=f"Updated feedback item {feedback_id} -> {new_status}",
            )
        )
        db.commit()
    return updated
