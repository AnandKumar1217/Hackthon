"""
Part 4: Official Messaging Channels (IExternalReportingChannel + WhatsApp Cloud API + Telegram Bot API).
Strictly official API interfaces + signature validation + idempotency + consent + privacy.
Zero unofficial WhatsApp Web scraping or exposed phone numbers.
"""
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import hmac
import math
from typing import Any
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import sanitize_log_text
from app.models import (
    AuditLog,
    CitizenReport,
    ExternalChannelMessage,
    Incident,
    IncidentReport,
    Ward,
)
from app.services.incident_service import (
    CATEGORY_DEFAULT_DEPT,
    build_initial_assessments,
    fuzz_public_coordinate,
    haversine_meters,
    next_reference_code,
    record_event_and_audit,
)
from app.sprint.crowd_corroboration import crowd_corroboration_service


@dataclass
class NormalizedInboundMessage:
    channel_type: str  # whatsapp | telegram
    provider_message_id: str
    sender_id_raw: str
    text: str
    latitude: float | None
    longitude: float | None
    consent_confirmed: bool
    has_media: bool
    media_mime: str | None
    timestamp: datetime


class IExternalReportingChannel(ABC):
    channel_type: str
    ALLOWED_MEDIA_MIMES: tuple[str, ...] = ("image/jpeg", "image/jpg", "image/png", "image/webp", "video/mp4")

    @abstractmethod
    def connection_status(self) -> str:
        ...

    def is_outbound_enabled(self) -> bool:
        return self.connection_status() == "CONNECTED" and bool(
            getattr(get_settings(), "MESSAGING_OUTBOUND_ACTIVATED", False)
        )

    def send_outbound_reply(self, *, recipient_hash: str, text: str) -> dict[str, Any]:
        """Never send external messages unless official provider credentials + explicit activation are configured."""
        return {
            "sent": False,
            "channel": self.channel_type,
            "channel_status": self.connection_status(),
            "reason": "Outbound messaging disabled: official API credentials and explicit activation flag are not enabled.",
        }

    def _validate_coordinates_and_media(
        self,
        *,
        latitude: float | None,
        longitude: float | None,
        has_media: bool,
        media_mime: str | None,
    ) -> None:
        if latitude is not None or longitude is not None:
            if latitude is None or longitude is None:
                raise ValueError("Both latitude and longitude must be provided together.")
            if not (math.isfinite(latitude) and math.isfinite(longitude)):
                raise ValueError("Coordinates must be finite numeric values.")
            if not (-90.0 <= latitude <= 90.0 and -180.0 <= longitude <= 180.0):
                raise ValueError("Invalid coordinates in inbound messaging payload.")
        if has_media and media_mime:
            if str(media_mime).strip().lower() not in self.ALLOWED_MEDIA_MIMES:
                raise ValueError(f"Unsupported messaging media MIME type: {media_mime}")

    @abstractmethod
    def verify_webhook_signature(self, raw_body: bytes, header_sig: str | None) -> bool:
        ...

    @abstractmethod
    def parse_inbound(self, payload: dict[str, Any]) -> NormalizedInboundMessage:
        ...

    def ingest_inbound_message(
        self,
        db: Session,
        *,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        msg = self.parse_inbound(payload)
        sender_hash = hashlib.sha256(f"{self.channel_type}:{msg.sender_id_raw}".encode("utf-8")).hexdigest()[:24]

        existing = db.scalar(
            select(ExternalChannelMessage).where(ExternalChannelMessage.provider_message_id == msg.provider_message_id)
        )
        if existing:
            return {
                "status": "deduplicated",
                "provider_message_id": msg.provider_message_id,
                "linked_report_id": str(existing.linked_report_id) if existing.linked_report_id else None,
                "reply_message": "We already received this report update safely. Thank you for helping Bengaluru flood responders.",
            }

        # Privacy consent gate before processing personal submission
        if not msg.consent_confirmed:
            rec = ExternalChannelMessage(
                channel_type=self.channel_type,
                provider_message_id=msg.provider_message_id,
                sender_hash=sender_hash,
                consent_confirmed=False,
                processing_status="AWAITING_CONSENT",
                payload_sanitized_json={"text_preview": sanitize_log_text(msg.text)[:120]},
                message_timestamp=msg.timestamp,
            )
            db.add(rec)
            db.commit()
            return {
                "status": "consent_required",
                "provider_message_id": msg.provider_message_id,
                "reply_message": (
                    "FLOODGUARD Privacy Notice: Your phone/handle is hashed and never published. "
                    "Reply with 'I CONSENT' plus your flood description and location pin to log a report."
                ),
            }

        # Missing location prompt
        if msg.latitude is None or msg.longitude is None:
            rec = ExternalChannelMessage(
                channel_type=self.channel_type,
                provider_message_id=msg.provider_message_id,
                sender_hash=sender_hash,
                consent_confirmed=True,
                processing_status="AWAITING_LOCATION",
                payload_sanitized_json={"text_preview": sanitize_log_text(msg.text)[:120]},
                message_timestamp=msg.timestamp,
            )
            db.add(rec)
            db.commit()
            return {
                "status": "location_required",
                "provider_message_id": msg.provider_message_id,
                "reply_message": "Please share your Location Pin in chat so we can route this alert to the right Bengaluru ward.",
            }

        if not (-90.0 <= msg.latitude <= 90.0 and -180.0 <= msg.longitude <= 180.0):
            raise ValueError("Invalid coordinates in inbound messaging payload.")

        # Nearest ward lookup
        wards = db.scalars(select(Ward)).all()
        nearest_ward = min(
            wards,
            key=lambda w: haversine_meters(msg.latitude or 12.97, msg.longitude or 77.59, w.latitude, w.longitude),
        ) if wards else None

        clean_desc = sanitize_log_text(msg.text.strip()) or "Flood report received via messaging channel."
        rep_ref = next_reference_code(db, "FG-MSG-2026", CitizenReport)
        report = CitizenReport(
            reference_code=rep_ref,
            reporter_user_id=None,
            reporter_display_name=f"{self.channel_type.title()} Reporter #{sender_hash[:6]}",
            category="road_waterlogging",
            title=clean_desc[:110],
            description=clean_desc,
            ward_id=nearest_ward.id if nearest_ward else None,
            address_label=f"Messaging Pin near {nearest_ward.name if nearest_ward else 'Bengaluru'}",
            latitude=msg.latitude,
            longitude=msg.longitude,
            location_accuracy_meters=25.0,
            location_source="messaging_pin",
            map_x=nearest_ward.map_x if nearest_ward else 550.0,
            map_y=nearest_ward.map_y if nearest_ward else 600.0,
            consent_given=True,
            submission_source=f"{self.channel_type}_bot",
            idempotency_key=f"msg-{self.channel_type}-{msg.provider_message_id}",
            client_captured_at=msg.timestamp,
            report_status="REPORTED",
        )
        db.add(report)
        db.flush()

        existing_inc = crowd_corroboration_service.attach_proximal_report_or_cluster(db, new_report=report)
        if existing_inc:
            incident = existing_inc
        else:
            inc_ref = next_reference_code(db, "INC-BLR-2026", Incident)
            incident = Incident(
                reference_code=inc_ref,
                title=report.title,
                summary=report.description,
                category="road_waterlogging",
                severity="medium",
                status="REPORTED",
                ward_id=nearest_ward.id if nearest_ward else uuid.uuid4(),
                address_label=report.address_label,
                latitude=msg.latitude,
                longitude=msg.longitude,
                public_latitude=fuzz_public_coordinate(msg.latitude),
                public_longitude=fuzz_public_coordinate(msg.longitude),
                map_x=report.map_x,
                map_y=report.map_y,
                elevation_meters=nearest_ward.elevation_meters if nearest_ward else 900.0,
                recommended_department_code=CATEGORY_DEFAULT_DEPT["road_waterlogging"],
                jurisdiction_confidence=0.75,
                jurisdiction_requires_verification=True,
                is_demo_data=True,
            )
            db.add(incident)
            db.flush()
            if nearest_ward:
                build_initial_assessments(db, incident=incident, ward=nearest_ward, severity="medium", category="road_waterlogging")

        db.add(IncidentReport(incident_id=incident.id, report_id=report.id))
        crowd_corroboration_service.evaluate_for_incident(db, incident=incident)

        ch_msg = ExternalChannelMessage(
            channel_type=self.channel_type,
            provider_message_id=msg.provider_message_id,
            sender_hash=sender_hash,
            consent_confirmed=True,
            processing_status="INGESTED",
            linked_report_id=report.id,
            payload_sanitized_json={
                "has_media": msg.has_media,
                "channel": self.channel_type,
                "ward": nearest_ward.name if nearest_ward else "Bengaluru",
            },
            message_timestamp=msg.timestamp,
        )
        db.add(ch_msg)
        record_event_and_audit(
            db,
            incident_id=incident.id,
            actor=None,
            actor_name=f"{self.channel_type.title()} Gateway",
            actor_role="INTEGRATION",
            event_type="report_received",
            title=f"Messaging Report {rep_ref} Linked",
            description=f"Ingested anonymized pin submission via official {self.channel_type} interface.",
            audit_action="MESSAGING_REPORT_INGESTED",
            target_id=rep_ref,
        )
        db.commit()

        tracking_path = f"/track/{rep_ref}"
        return {
            "status": "accepted",
            "channel_status": self.connection_status(),
            "provider_message_id": msg.provider_message_id,
            "report_id": str(report.id),
            "report_reference": rep_ref,
            "incident_id": str(incident.id),
            "incident_reference": incident.reference_code,
            "privacy_safe_tracking_path": tracking_path,
            "reply_message": (
                f"Report {rep_ref} logged safely for {nearest_ward.name if nearest_ward else 'Bengaluru'}. "
                f"Track status (no phone number exposed): {tracking_path}. Emergency helpline: 112 / BBMP 1533."
            ),
        }


class WhatsAppCloudChannelAdapter(IExternalReportingChannel):
    channel_type = "whatsapp"

    def connection_status(self) -> str:
        settings = get_settings()
        return "CONNECTED" if getattr(settings, "WHATSAPP_ACCESS_TOKEN", "") else "NOT_CONNECTED"

    def verify_webhook_signature(self, raw_body: bytes, header_sig: str | None) -> bool:
        secret = get_settings().JWT_SECRET_KEY
        wa_secret = getattr(get_settings(), "WHATSAPP_APP_SECRET", "") or secret
        if not header_sig or not header_sig.startswith("sha256="):
            return False
        expected = "sha256=" + hmac.new(wa_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, header_sig)

    def parse_inbound(self, payload: dict[str, Any]) -> NormalizedInboundMessage:
        msg_id = str(payload.get("message_id") or payload.get("id") or "").strip()
        if not msg_id:
            raise ValueError("Missing WhatsApp message_id.")
        loc = payload.get("location") or {}
        if not isinstance(loc, dict):
            raise ValueError("Invalid location object in WhatsApp payload.")
        try:
            lat = float(loc["latitude"]) if "latitude" in loc else None
            lng = float(loc["longitude"]) if "longitude" in loc else None
        except (TypeError, ValueError) as exc:
            raise ValueError("Non-numeric coordinates in inbound WhatsApp payload.") from exc
        has_media = bool(payload.get("has_media", False))
        media_mime = payload.get("media_mime")
        self._validate_coordinates_and_media(
            latitude=lat,
            longitude=lng,
            has_media=has_media,
            media_mime=media_mime,
        )
        ts_raw = payload.get("timestamp")
        ts = datetime.now(timezone.utc)
        if isinstance(ts_raw, str):
            try:
                ts = datetime.fromisoformat(ts_raw.replace("Z", "+00:00"))
            except Exception:
                pass
        return NormalizedInboundMessage(
            channel_type="whatsapp",
            provider_message_id=msg_id,
            sender_id_raw=str(payload.get("from_phone") or payload.get("from") or "unknown"),
            text=str(payload.get("text") or payload.get("caption") or ""),
            latitude=lat,
            longitude=lng,
            consent_confirmed=bool(payload.get("consent_confirmed", False)),
            has_media=has_media,
            media_mime=media_mime,
            timestamp=ts,
        )


class TelegramBotChannelAdapter(IExternalReportingChannel):
    channel_type = "telegram"

    def connection_status(self) -> str:
        return "CONNECTED" if getattr(get_settings(), "TELEGRAM_BOT_TOKEN", "") else "NOT_CONNECTED"

    def verify_webhook_signature(self, raw_body: bytes, header_sig: str | None) -> bool:
        expected_tok = getattr(get_settings(), "TELEGRAM_WEBHOOK_SECRET", "") or "dev-telegram-webhook-secret"
        return bool(header_sig and hmac.compare_digest(expected_tok, header_sig))

    def parse_inbound(self, payload: dict[str, Any]) -> NormalizedInboundMessage:
        msg = payload.get("message") or payload
        msg_id = str(msg.get("message_id") or payload.get("update_id") or "").strip()
        if not msg_id:
            raise ValueError("Missing Telegram message_id.")
        loc = msg.get("location") or {}
        if not isinstance(loc, dict):
            raise ValueError("Invalid location object in Telegram payload.")
        try:
            lat = float(loc["latitude"]) if "latitude" in loc else None
            lng = float(loc["longitude"]) if "longitude" in loc else None
        except (TypeError, ValueError) as exc:
            raise ValueError("Non-numeric coordinates in inbound Telegram payload.") from exc
        has_media = bool(msg.get("photo") or payload.get("has_media", False))
        media_mime = payload.get("media_mime") or ("image/jpeg" if msg.get("photo") else None)
        self._validate_coordinates_and_media(
            latitude=lat,
            longitude=lng,
            has_media=has_media,
            media_mime=media_mime,
        )
        chat = msg.get("chat") or {}
        return NormalizedInboundMessage(
            channel_type="telegram",
            provider_message_id=msg_id,
            sender_id_raw=str(chat.get("id") or msg.get("from_user_id") or "unknown"),
            text=str(msg.get("text") or msg.get("caption") or ""),
            latitude=lat,
            longitude=lng,
            consent_confirmed=bool(payload.get("consent_confirmed", msg.get("consent_confirmed", False))),
            has_media=has_media,
            media_mime=media_mime,
            timestamp=datetime.now(timezone.utc),
        )


whatsapp_adapter = WhatsAppCloudChannelAdapter()
telegram_adapter = TelegramBotChannelAdapter()
