from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.storage import get_storage_backend
from app.intelligence.config import intelligence_config
from app.intelligence.duplicates.geospatial_clustering import find_nearby_incidents_for_clustering
from app.intelligence.duplicates.image_similarity import (
    compute_dhash,
    compute_hsv_histogram,
    histogram_similarity,
    perceptual_similarity,
)
from app.intelligence.duplicates.text_similarity import compute_text_similarity
from app.models import (
    CitizenReport,
    DuplicateSuggestion,
    Incident,
    IncidentReport,
    MediaAsset,
)


def _load_incident_primary_media_sigs(db: Session, incident_id) -> tuple[int | None, list[float] | None]:
    link = db.scalar(select(IncidentReport).where(IncidentReport.incident_id == incident_id))
    if not link:
        return None, None
    asset = db.scalar(select(MediaAsset).where(MediaAsset.report_id == link.report_id))
    if not asset:
        return None, None
    raw = None
    if asset.storage_key and asset.storage_backend == "local":
        try:
            raw = get_storage_backend().read(asset.storage_key)
        except Exception:
            raw = None
    return (
        compute_dhash(raw_bytes=raw, inline_data_uri=asset.inline_data_uri),
        compute_hsv_histogram(raw_bytes=raw, inline_data_uri=asset.inline_data_uri),
    )


def evaluate_duplicates_for_incident(
    db: Session,
    *,
    source_incident: Incident,
    source_report: CitizenReport,
    source_image_hash: int | None,
    source_image_hist: list[float] | None = None,
) -> list[dict[str, Any]]:
    """
    Multi-signal duplicate & clustering analysis:
    1. Geographic distance
    2. Time difference
    3. Perceptual image hash similarity
    4. Text similarity
    5. Category match
    6. Nearby active incidents

    Distinguishes: EXACT_DUPLICATE, LIKELY_DUPLICATE, RELATED_REPORT,
                   INDEPENDENT_INCIDENT, INSUFFICIENT_EVIDENCE.
    """
    nearby = find_nearby_incidents_for_clustering(
        db,
        latitude=source_incident.latitude,
        longitude=source_incident.longitude,
        exclude_incident_id=source_incident.id,
        max_distance_meters=intelligence_config.duplicate_max_distance_meters,
    )

    suggestions_out: list[dict[str, Any]] = []
    source_text = f"{source_report.title} {source_report.description} {source_report.address_label}"

    for cand, dist_m in nearby:
        time_diff_mins = abs(
            (source_incident.created_at - cand.created_at).total_seconds()
        ) / 60.0
        if time_diff_mins > intelligence_config.duplicate_time_window_minutes:
            continue

        cand_hash, cand_hist = _load_incident_primary_media_sigs(db, cand.id)
        dhash_sim = perceptual_similarity(source_image_hash, cand_hash)
        hsv_sim = histogram_similarity(source_image_hist, cand_hist)
        img_sim = round(0.60 * dhash_sim + 0.40 * hsv_sim, 3) if (source_image_hist and cand_hist) else dhash_sim
        cand_text = f"{cand.title} {cand.summary} {cand.address_label}"
        txt_sim = compute_text_similarity(source_text, cand_text)
        cat_match = source_incident.category == cand.category

        # Weighted multi-signal score
        geo_score = max(0.0, 1.0 - (dist_m / intelligence_config.duplicate_max_distance_meters))
        time_score = max(0.0, 1.0 - (time_diff_mins / intelligence_config.duplicate_time_window_minutes))
        cat_score = 1.0 if cat_match else 0.35

        combined = round(
            0.35 * geo_score
            + 0.20 * time_score
            + 0.20 * txt_sim
            + 0.15 * img_sim
            + 0.10 * cat_score,
            3,
        )

        if len(source_report.description.strip()) < 10 and source_image_hash is None:
            classification = "INSUFFICIENT_EVIDENCE"
        elif dist_m <= 60 and (img_sim >= 0.85 or txt_sim >= 0.72) and time_diff_mins <= 60:
            classification = "EXACT_DUPLICATE"
        elif combined >= 0.62 or (dist_m <= 200 and cat_match and time_diff_mins <= 90):
            classification = "LIKELY_DUPLICATE"
        elif combined >= 0.42:
            classification = "RELATED_REPORT"
        else:
            classification = "INDEPENDENT_INCIDENT"

        if classification == "INDEPENDENT_INCIDENT":
            continue

        reasons = [
            f"Spatial distance: {round(dist_m)}m apart",
            f"Time difference: {round(time_diff_mins, 1)} min(s)",
            f"Category match: {'Yes (' + source_incident.category + ')' if cat_match else 'No'}",
            f"Text similarity: {int(round(txt_sim * 100))}%",
        ]
        if source_image_hash is not None and cand_hash is not None:
            reasons.append(f"Image perceptual similarity (dHash): {int(round(img_sim * 100))}%")

        # Persist or update suggestion without deleting original reports
        existing = db.scalar(
            select(DuplicateSuggestion).where(
                DuplicateSuggestion.source_incident_id == source_incident.id,
                DuplicateSuggestion.candidate_incident_id == cand.id,
            )
        )
        if existing:
            existing.match_classification = classification
            existing.similarity_score = combined
            existing.distance_meters = round(dist_m, 1)
            existing.time_diff_minutes = round(time_diff_mins, 1)
            existing.image_similarity = img_sim
            existing.text_similarity = txt_sim
            existing.category_match = cat_match
            existing.reasons_json = reasons
            sug = existing
        else:
            sug = DuplicateSuggestion(
                source_incident_id=source_incident.id,
                candidate_incident_id=cand.id,
                match_classification=classification,
                similarity_score=combined,
                distance_meters=round(dist_m, 1),
                time_diff_minutes=round(time_diff_mins, 1),
                image_similarity=img_sim,
                text_similarity=txt_sim,
                category_match=cat_match,
                reasons_json=reasons,
            )
            db.add(sug)
            db.flush()

        suggestions_out.append(
            {
                "id": str(sug.id),
                "candidate_incident_id": str(cand.id),
                "candidate_reference_code": cand.reference_code,
                "candidate_title": cand.title,
                "match_classification": classification,
                "similarity_score": combined,
                "distance_meters": round(dist_m, 1),
                "time_diff_minutes": round(time_diff_mins, 1),
                "image_similarity": img_sim,
                "text_similarity": txt_sim,
                "category_match": cat_match,
                "reasons": reasons,
                "operator_decision": sug.operator_decision,
            }
        )

    return suggestions_out
