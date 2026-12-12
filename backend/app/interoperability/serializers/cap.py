"""
OASIS Common Alerting Protocol (CAP) v1.2 Serializer & Entity-Safe XML Parser.
Strict Governance Rule:
- FLOODGUARD cannot impersonate official government broadcasters (IMD, KSNDMC, NDMA, BBMP).
- Generated CAP envelopes explicitly carry status='Test' or 'Exercise' and scope='Restricted' / coordination disclosure.
- XML parser explicitly rejects <!DOCTYPE or <!ENTITY declarations (XXE prevention).
"""
from datetime import datetime, timedelta, timezone
import re
from typing import Any
from xml.etree import ElementTree as ET

CAP_NS = "urn:oasis:names:tc:emergency:cap:1.2"
ALLOWED_CAP_STATUS = {"Actual", "Exercise", "System", "Test", "Draft"}
ALLOWED_CAP_MSG_TYPE = {"Alert", "Update", "Cancel", "Ack", "Error"}
ALLOWED_CAP_SEVERITY = {"Extreme", "Severe", "Moderate", "Minor", "Unknown"}
ALLOWED_CAP_URGENCY = {"Immediate", "Expected", "Future", "Past", "Unknown"}
ALLOWED_CAP_CERTAINTY = {"Observed", "Likely", "Possible", "Unlikely", "Unknown"}
SPOOFED_AUTHORITY_DOMAINS = {"imd.gov.in", "ksndmc.org", "ndma.gov.in", "bbmp.gov.in"}


def _map_incident_severity_to_cap(sev: str) -> str:
    return {
        "critical": "Severe",
        "high": "Moderate",
        "medium": "Minor",
        "low": "Minor",
    }.get((sev or "").lower(), "Unknown")


def serialize_cap_alert_json_and_xml(
    *,
    alert_id: str,
    event: str,
    headline: str,
    description: str,
    severity: str,
    urgency: str = "Expected",
    certainty: str = "Possible",
    status: str = "Test",
    msg_type: str = "Alert",
    latitude: float = 12.9716,
    longitude: float = 77.5946,
    radius_km: float = 1.5,
    area_desc: str = "Bengaluru Urban Flood Coordination Zone (Simulated/Verification)",
    verified_incident: bool = False,
    effective_at: datetime | None = None,
    expires_hours: int = 6,
) -> dict[str, Any]:
    """Serialize an incident or advisory into OASIS CAP v1.2 structured dict + XML document."""
    now = datetime.now(timezone.utc)
    eff = effective_at or now
    if eff.tzinfo is None:
        eff = eff.replace(tzinfo=timezone.utc)
    exp = eff + timedelta(hours=max(1, min(48, expires_hours)))

    # Enforce strict governance: unverified alerts MUST remain Test/Exercise & non-statutory
    safe_status = status if status in {"Test", "Exercise", "Draft", "System"} else "Exercise"
    cap_sev = severity if severity in ALLOWED_CAP_SEVERITY else _map_incident_severity_to_cap(severity)
    cap_urg = urgency if urgency in ALLOWED_CAP_URGENCY else "Expected"
    cap_cert = certainty if certainty in ALLOWED_CAP_CERTAINTY else ("Observed" if verified_incident else "Possible")
    safe_msg_type = msg_type if msg_type in ALLOWED_CAP_MSG_TYPE else "Alert"

    sender = "floodguard-coordination@demo.local"
    disclosure = (
        "INTERNAL COORDINATION / EXERCISE CAP PAYLOAD — NOT an official statutory IMD, KSNDMC, or BBMP public emergency broadcast."
    )

    cap_dict: dict[str, Any] = {
        "schema": CAP_NS,
        "identifier": alert_id,
        "sender": sender,
        "sent": now.strftime("%Y-%m-%dT%H:%M:%S+00:00"),
        "status": safe_status,
        "msgType": safe_msg_type,
        "scope": "Restricted",
        "restriction": disclosure,
        "info": {
            "language": "en-IN",
            "category": "Met",
            "event": event,
            "urgency": cap_urg,
            "severity": cap_sev,
            "certainty": cap_cert,
            "effective": eff.strftime("%Y-%m-%dT%H:%M:%S+00:00"),
            "expires": exp.strftime("%Y-%m-%dT%H:%M:%S+00:00"),
            "senderName": "FLOODGUARD Decision-Support Platform (Non-Statutory)",
            "headline": headline[:160],
            "description": f"{description} [{disclosure}]",
            "parameter": [
                {"valueName": "verification_status", "value": "OPERATOR_VERIFIED" if verified_incident else "UNVERIFIED_INTAKE"},
                {"valueName": "official_agency_broadcast", "value": "false"},
            ],
            "area": {
                "areaDesc": area_desc,
                "circle": f"{round(latitude, 4)},{round(longitude, 4)} {round(radius_km, 2)}",
            },
        },
    }

    root = ET.Element("alert", xmlns=CAP_NS)
    for tag in ("identifier", "sender", "sent", "status", "msgType", "scope", "restriction"):
        el = ET.SubElement(root, tag)
        el.text = str(cap_dict[tag])

    info_el = ET.SubElement(root, "info")
    info = cap_dict["info"]
    for tag in ("language", "category", "event", "urgency", "severity", "certainty", "effective", "expires", "senderName", "headline", "description"):
        el = ET.SubElement(info_el, tag)
        el.text = str(info[tag])
    for param in info["parameter"]:
        p_el = ET.SubElement(info_el, "parameter")
        vn = ET.SubElement(p_el, "valueName")
        vn.text = param["valueName"]
        vv = ET.SubElement(p_el, "value")
        vv.text = param["value"]

    area_el = ET.SubElement(info_el, "area")
    ad = ET.SubElement(area_el, "areaDesc")
    ad.text = info["area"]["areaDesc"]
    circ = ET.SubElement(area_el, "circle")
    circ.text = info["area"]["circle"]

    xml_str = ET.tostring(root, encoding="unicode")
    return {"cap_json": cap_dict, "cap_xml": xml_str}


def parse_and_validate_cap_xml(xml_payload: str) -> dict[str, Any]:
    """Parse CAP v1.2 XML safely (blocking XXE/DOCTYPE) and reject spoofed statutory senders."""
    if not xml_payload or not xml_payload.strip():
        raise ValueError("Empty CAP XML payload.")
    if re.search(r"<!DOCTYPE|<!ENTITY", xml_payload, re.IGNORECASE):
        raise ValueError("Security rejection: XML DOCTYPE/ENTITY declarations are forbidden (XXE protection).")

    try:
        root = ET.fromstring(xml_payload)
    except ET.ParseError as exc:
        raise ValueError(f"Malformed XML payload: {exc}") from exc

    local_name = root.tag.split("}")[-1]
    if local_name != "alert":
        raise ValueError(f"Root XML element must be <alert>, got <{local_name}>.")

    def _find_text(parent: ET.Element, name: str) -> str | None:
        for child in parent:
            if child.tag.split("}")[-1] == name:
                return (child.text or "").strip()
        return None

    def _find_el(parent: ET.Element, name: str) -> ET.Element | None:
        for child in parent:
            if child.tag.split("}")[-1] == name:
                return child
        return None

    identifier = _find_text(root, "identifier")
    sender = _find_text(root, "sender")
    sent = _find_text(root, "sent")
    cap_status = _find_text(root, "status")
    msg_type = _find_text(root, "msgType")

    if not all([identifier, sender, sent, cap_status, msg_type]):
        raise ValueError("Missing mandatory CAP v1.2 <alert> fields (identifier, sender, sent, status, msgType).")
    if cap_status not in ALLOWED_CAP_STATUS:
        raise ValueError(f"Invalid CAP <status> '{cap_status}'.")
    if msg_type not in ALLOWED_CAP_MSG_TYPE:
        raise ValueError(f"Invalid CAP <msgType> '{msg_type}'.")

    sender_domain = sender.split("@")[-1].lower() if "@" in sender else sender.lower()
    if any(dom in sender_domain for dom in SPOOFED_AUTHORITY_DOMAINS) and cap_status == "Actual":
        raise ValueError(
            f"Governance rejection: unverified ingestion cannot accept Actual CAP broadcast claiming government domain '{sender_domain}'."
        )

    info_el = _find_el(root, "info")
    if info_el is None:
        raise ValueError("CAP XML missing <info> block.")
    severity = _find_text(info_el, "severity") or "Unknown"
    urgency = _find_text(info_el, "urgency") or "Unknown"
    certainty = _find_text(info_el, "certainty") or "Unknown"
    if severity not in ALLOWED_CAP_SEVERITY or urgency not in ALLOWED_CAP_URGENCY or certainty not in ALLOWED_CAP_CERTAINTY:
        raise ValueError("Invalid CAP severity, urgency, or certainty enumeration.")

    area_el = _find_el(info_el, "area")
    return {
        "valid_cap_v1_2": True,
        "identifier": identifier,
        "sender": sender,
        "sent": sent,
        "status": cap_status,
        "msgType": msg_type,
        "event": _find_text(info_el, "event"),
        "severity": severity,
        "urgency": urgency,
        "certainty": certainty,
        "areaDesc": _find_text(area_el, "areaDesc") if area_el is not None else None,
        "circle": _find_text(area_el, "circle") if area_el is not None else None,
    }
