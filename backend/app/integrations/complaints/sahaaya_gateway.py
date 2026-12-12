from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Incident, OfficialComplaint, User
from app.services.incident_service import record_event_and_audit


class SahaayaGatewayService:
    """
    BBMP Sahaaya 2.0 Grievance Gateway implementing three strictly separated modes:
      - MODE A (DIRECT_API): Disabled / NOT_CONNECTED unless authorized SAHAAYA_API_URL & SAHAAYA_API_KEY tested.
      - MODE B (ASSISTED_SUBMISSION): Builds structured verified packet for manual operator entry into Sahaaya 2.0,
        recording external complaint reference ONLY when explicitly confirmed.
      - MODE C (AUTHORIZED_NOTIFICATION): Logs notification dispatches to approved municipal recipients.
    """

    @staticmethod
    def build_assisted_package_payload(incident: Incident, evidence_count: int) -> dict[str, Any]:
        latest_ai = sorted(incident.ai_assessments, key=lambda a: a.version_number)[-1] if incident.ai_assessments else None
        return {
            "internal_incident_id": str(incident.id),
            "incident_reference": incident.reference_code,
            "ward_id": str(incident.ward_id),
            "address_label": incident.address_label,
            "coordinates": {"lat": incident.latitude, "lng": incident.longitude},
            "category": incident.category,
            "severity": incident.severity,
            "fpi_score": incident.fpi_score,
            "evidence_count": evidence_count,
            "advisory_summary_note": (
                f"AI ADVISORY ONLY (Human verification required): {latest_ai.explanation_summary}"
                if latest_ai
                else "No AI assessment recorded."
            ),
            "manual_submission_checklist": [
                "Verify exact Bengaluru ward and landmark coordinates in BBMP Sahaaya 2.0 portal.",
                "Attach operator-verified photo/location summary without disclosing private citizen contacts unless consent recorded.",
                "Record official Sahaaya docket number below only AFTER BBMP portal confirms receipt.",
            ],
        }

    @staticmethod
    def attempt_direct_submit_or_fail(
        db: Session,
        complaint: OfficialComplaint,
        operator: User,
    ) -> tuple[bool, str]:
        settings = get_settings()
        if not settings.SAHAAYA_API_URL or not settings.SAHAAYA_API_KEY:
            complaint.integration_status = "NOT_CONNECTED"
            complaint.failure_reason = (
                "BBMP Sahaaya 2.0 direct municipal REST API is not publicly open or configured. "
                "Use Mode B (Assisted Submission) to submit manually and confirm external reference."
            )
            db.commit()
            return False, complaint.failure_reason
        # Even if configured in env, never fake a 200 submission without live integration test
        complaint.failure_reason = "Direct API endpoint transmission not implemented/tested for external target."
        db.commit()
        return False, complaint.failure_reason

    @staticmethod
    def confirm_assisted_submission(
        db: Session,
        complaint: OfficialComplaint,
        operator: User,
        external_reference_id: str,
        confirmation_note: str = "",
    ) -> OfficialComplaint:
        ref = external_reference_id.strip()
        if len(ref) < 4:
            raise ValueError("A valid external grievance reference ID returned by BBMP Sahaaya is required.")

        now = datetime.now(timezone.utc)
        complaint.submission_mode = "ASSISTED_SUBMISSION"
        complaint.external_reference_id = ref
        complaint.status = "SUBMITTED_ASSISTED_CONFIRMED"
        complaint.submitted_at = now
        complaint.failure_reason = None
        complaint.confirmation_evidence_json = {
            "confirmed_by": operator.full_name,
            "confirmed_at": now.isoformat(),
            "confirmation_note": confirmation_note.strip(),
            "mode": "ASSISTED_SUBMISSION",
        }
        record_event_and_audit(
            db,
            incident_id=complaint.incident_id,
            actor=operator,
            actor_name=operator.full_name,
            actor_role=operator.role.value,
            event_type="complaint_assisted_confirmed",
            title=f"Grievance Reference Recorded ({ref})",
            description=(
                f"Operator recorded confirmed assisted submission reference '{ref}' "
                f"for packet {complaint.package_reference}."
            ),
            audit_action="COMPLAINT_ASSISTED_CONFIRMED",
            target_id=complaint.package_reference,
            is_public_to_citizen=False,
        )
        db.commit()
        db.refresh(complaint)
        return complaint
