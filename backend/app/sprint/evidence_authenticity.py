"""
Part 1: EvidenceAuthenticityService.
Evaluates live-camera vs imported capture context, EXIF consistency prior to stripping,
timestamp skew, GPS accuracy & coordinate mismatch, exact SHA-256 & perceptual dHash matches.
Outputs risk indicators ONLY — never automatically accuses citizens of fraud.
"""
from datetime import datetime, timezone
from io import BytesIO
from typing import Any
import uuid

from PIL import ExifTags, Image
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.intelligence.duplicates.image_similarity import compute_dhash, perceptual_similarity
from app.intelligence.image.quality import assess_image_quality
from app.models import AuditLog, CitizenReport, EvidenceAuthenticityAssessment, MediaAsset, User
from app.services.incident_service import haversine_meters

AUTHENTICITY_STATUSES: tuple[str, ...] = (
    "AUTHENTICITY_HIGH",
    "AUTHENTICITY_REVIEW_REQUIRED",
    "POSSIBLE_DUPLICATE",
    "TIMESTAMP_SUSPICIOUS",
    "LOCATION_MISMATCH",
    "INSUFFICIENT_EVIDENCE",
)


def extract_safe_exif_summary(raw_bytes: bytes | None) -> dict[str, Any]:
    """Read safe pre-strip EXIF metadata (timestamp presence, GPS presence/approx, camera class) without device serials."""
    if not raw_bytes:
        return {"has_exif": False}
    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            exif = img.getexif()
            if not exif:
                return {"has_exif": False}
            named = {ExifTags.TAGS.get(k, str(k)): v for k, v in exif.items()}
            dt_orig = str(named.get("DateTimeOriginal") or named.get("DateTime") or "")[:32] or None
            has_gps = 34853 in exif or "GPSInfo" in named
            has_make = bool(named.get("Make") or named.get("Model"))
            return {
                "has_exif": True,
                "exif_datetime_present": bool(dt_orig),
                "exif_datetime_raw": dt_orig,
                "exif_gps_tag_present": has_gps,
                "camera_metadata_present": has_make,
            }
    except Exception:
        return {"has_exif": False}


class EvidenceAuthenticityService:
    TIMESTAMP_SKEW_SUSPICIOUS_SECONDS = 900.0  # 15 minutes
    MAX_ACCEPTABLE_GPS_ACCURACY_M = 200.0
    DUPLICATE_DHASH_THRESHOLD = 0.88

    def evaluate(
        self,
        db: Session,
        *,
        report: CitizenReport,
        asset: MediaAsset | None = None,
        raw_bytes: bytes | None = None,
        inline_data_uri: str | None = None,
    ) -> EvidenceAuthenticityAssessment:
        now = datetime.now(timezone.utc)
        indicators: list[str] = []
        explanations: list[str] = []
        dup_id: uuid.UUID | None = None
        max_sim = 0.0

        capture_src = asset.capture_source if asset else "no_media"
        client_ts = (
            (asset.client_captured_at if asset else None)
            or report.client_captured_at
        )
        server_ts = asset.server_received_at if asset else report.reported_at
        if server_ts.tzinfo is None:
            server_ts = server_ts.replace(tzinfo=timezone.utc)
        if client_ts and client_ts.tzinfo is None:
            client_ts = client_ts.replace(tzinfo=timezone.utc)

        delta_sec: float | None = None
        if client_ts:
            delta_sec = round((server_ts - client_ts).total_seconds(), 2)
            if delta_sec < -120.0:
                indicators.append("CLOCK_AHEAD_FUTURE")
                explanations.append("Device capture timestamp is >2m ahead of server receipt UTC time.")
            elif abs(delta_sec) > self.TIMESTAMP_SKEW_SUSPICIOUS_SECONDS:
                if report.is_delayed_offline_submission:
                    indicators.append("DELAYED_OFFLINE_SYNC")
                    explanations.append(
                        f"Offline report delayed {int(delta_sec)}s; marked as delayed evidence requiring freshness review."
                    )
                else:
                    indicators.append("TIMESTAMP_SKEW_LARGE")
                    explanations.append(
                        f"Capture-to-server timestamp gap of {int(delta_sec)}s exceeds live threshold."
                    )

        gps_acc = report.location_accuracy_meters
        if gps_acc is not None and gps_acc > self.MAX_ACCEPTABLE_GPS_ACCURACY_M:
            indicators.append("LOW_GPS_ACCURACY")
            explanations.append(f"Reported GPS accuracy radius ±{round(gps_acc)}m exceeds 200m reliability threshold.")

        if asset:
            # 1. Exact SHA-256 duplicate check against OTHER assets
            if asset.evidence_sha256:
                exact_dup = db.scalar(
                    select(MediaAsset).where(
                        MediaAsset.evidence_sha256 == asset.evidence_sha256,
                        MediaAsset.id != asset.id,
                    )
                )
                if exact_dup:
                    dup_id = exact_dup.id
                    max_sim = 1.0
                    indicators.append("EXACT_SHA256_DUPLICATE")
                    explanations.append("Uploaded image digest matches a previously submitted media asset.")

            # 2. Perceptual dHash near-duplicate check
            dhash_val = compute_dhash(raw_bytes=raw_bytes, inline_data_uri=inline_data_uri)
            if dhash_val is not None:
                asset.dhash_hex = format(dhash_val, "016x")
                prior_assets = db.scalars(
                    select(MediaAsset)
                    .where(MediaAsset.id != asset.id, MediaAsset.dhash_hex.is_not(None))
                    .order_by(desc(MediaAsset.server_received_at))
                    .limit(40)
                ).all()
                for prior in prior_assets:
                    try:
                        prior_int = int(prior.dhash_hex or "0", 16)
                    except ValueError:
                        continue
                    sim = perceptual_similarity(dhash_val, prior_int)
                    if sim >= self.DUPLICATE_DHASH_THRESHOLD and sim > max_sim:
                        max_sim = sim
                        dup_id = prior.id
                if max_sim >= self.DUPLICATE_DHASH_THRESHOLD and "EXACT_SHA256_DUPLICATE" not in indicators:
                    indicators.append("PERCEPTUAL_NEAR_DUPLICATE")
                    explanations.append(
                        f"Perceptual dHash similarity {round(max_sim * 100)}% against existing uploaded evidence."
                    )

            # 3. Screenshot / quality inspection
            q = assess_image_quality(raw_bytes=raw_bytes, inline_data_uri=inline_data_uri)
            if q.get("possible_screenshot"):
                indicators.append("POSSIBLE_SCREENSHOT_OR_RESCREEN")
                explanations.append("Uniform UI histogram suggests possible screenshot or re-photographed display.")
            if capture_src == "gallery_import":
                indicators.append("IMPORTED_MEDIA")
                explanations.append("Imported gallery media has lower provenance trust than direct live camera capture.")
            elif capture_src == "live_camera":
                indicators.append("LIVE_CAMERA_CAPTURE")
                explanations.append(
                    "Submitted via in-app live camera path (advisory provenance cue only — NOT proof of authenticity; screen replay or spoofing remains possible)."
                )

        # Location consistency check against selected ward centroid (>25km outlier)
        if report.ward_id:
            from app.models import Ward

            ward = db.get(Ward, report.ward_id)
            if ward and haversine_meters(report.latitude, report.longitude, ward.latitude, ward.longitude) > 25000:
                indicators.append("WARD_COORDINATE_MISMATCH")
                explanations.append("Reported GPS pin lies >25km outside assigned Bengaluru ward boundary.")

        # Compute summary status conservatively (risk indicator ONLY, never proof of dishonesty)
        if not asset:
            status = "INSUFFICIENT_EVIDENCE"
            explanations.append("Text/location-only emergency report preserved safely; no photograph attached.")
        elif "WARD_COORDINATE_MISMATCH" in indicators:
            status = "LOCATION_MISMATCH"
        elif dup_id is not None:
            status = "POSSIBLE_DUPLICATE"
        elif "CLOCK_AHEAD_FUTURE" in indicators or "TIMESTAMP_SKEW_LARGE" in indicators:
            status = "TIMESTAMP_SUSPICIOUS"
        elif (
            capture_src == "live_camera"
            and "POSSIBLE_SCREENSHOT_OR_RESCREEN" not in indicators
            and "DELAYED_OFFLINE_SYNC" not in indicators
            and "LOW_GPS_ACCURACY" not in indicators
        ):
            status = "AUTHENTICITY_HIGH"
        else:
            status = "AUTHENTICITY_REVIEW_REQUIRED"

        existing_versions = db.scalars(
            select(EvidenceAuthenticityAssessment).where(EvidenceAuthenticityAssessment.report_id == report.id)
        ).all()
        rec = EvidenceAuthenticityAssessment(
            report_id=report.id,
            media_asset_id=asset.id if asset else None,
            version_number=len(existing_versions) + 1,
            status=status,
            capture_source=capture_src,
            timestamp_delta_seconds=delta_sec,
            gps_accuracy_meters=gps_acc,
            duplicate_media_match_id=dup_id,
            perceptual_similarity=max_sim,
            indicators_json=indicators,
            explanations_json=explanations,
            operator_decision="pending_review",
            created_at=now,
        )
        db.add(rec)
        db.flush()
        return rec

    def record_operator_decision(
        self,
        db: Session,
        *,
        report_id: uuid.UUID,
        decision: str,
        actor: User,
        note: str | None = None,
    ) -> EvidenceAuthenticityAssessment:
        if decision not in {"accepted", "more_evidence_requested", "marked_suspicious"}:
            raise ValueError("Decision must be accepted, more_evidence_requested, or marked_suspicious.")
        rec = db.scalar(
            select(EvidenceAuthenticityAssessment)
            .where(EvidenceAuthenticityAssessment.report_id == report_id)
            .order_by(desc(EvidenceAuthenticityAssessment.version_number))
        )
        if not rec:
            report = db.get(CitizenReport, report_id)
            if not report:
                raise ValueError("Citizen report not found.")
            asset = db.scalar(select(MediaAsset).where(MediaAsset.report_id == report.id))
            rec = self.evaluate(db, report=report, asset=asset)

        rec.operator_decision = decision
        rec.reviewed_by_name = actor.full_name
        rec.review_note = (note or "").strip() or f"Operator marked evidence as {decision}."
        db.add(
            AuditLog(
                actor_user_id=actor.id,
                actor_name=actor.full_name,
                actor_role=actor.role.value,
                action="EVIDENCE_REVIEW_RECORDED",
                target_id=str(report_id),
                details=f"Evidence authenticity decision '{decision}': {rec.review_note}",
            )
        )
        db.commit()
        db.refresh(rec)
        return rec


evidence_authenticity_service = EvidenceAuthenticityService()
