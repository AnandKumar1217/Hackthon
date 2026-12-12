"""
Regression test suite for FLOODGUARD Critical Audit Findings Remediation:
- Priority 1: Telugu ('te') validation across auth/guest/profile + password minimum (>=8)
  + delayed offline submission metadata & idempotency preservation.
- Priority 3: GeospatialFeature properties_json/feature_type fix in assistant.py &
  decision_support.py with restricted substation redaction intact.
"""
from datetime import datetime, timedelta, timezone
import uuid

from app.models import GeospatialFeature, Incident, OfflineSubmissionMetadata, Ward


def _login(client, email: str, password: str) -> dict:
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


def _hdr(tok: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {tok}"}


def test_telugu_language_supported_across_auth_guest_and_profile(client):
    suffix = uuid.uuid4().hex[:8]
    # 1. Guest session in Telugu ('te') succeeds
    guest_res = client.post(
        "/api/v1/auth/guest",
        json={"full_name": "Telugu Guest", "preferred_language": "te"},
    )
    assert guest_res.status_code == 201, guest_res.text
    assert guest_res.json()["user"]["preferred_language"] == "te"

    # 2. Password minimum (< 8 chars) rejected with 422
    short_pw_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Short Pass",
            "email": f"short_{suffix}@floodguard.demo",
            "password": "short7",
            "preferred_language": "te",
        },
    )
    assert short_pw_res.status_code == 422, short_pw_res.text

    # 3. Citizen registration with Telugu ('te') and >= 8 char password succeeds
    reg_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Telugu Citizen",
            "email": f"te_{suffix}@floodguard.demo",
            "password": "ValidPassword#2026",
            "preferred_language": "te",
        },
    )
    assert reg_res.status_code == 201, reg_res.text
    tok = reg_res.json()["access_token"]
    assert reg_res.json()["user"]["preferred_language"] == "te"

    # 4. Profile update switching to 'kn' and back to 'te' persists cleanly
    upd_kn = client.patch("/api/v1/users/me", headers=_hdr(tok), json={"preferred_language": "kn"})
    assert upd_kn.status_code == 200, upd_kn.text
    assert upd_kn.json()["preferred_language"] == "kn"

    upd_te = client.patch("/api/v1/users/me", headers=_hdr(tok), json={"preferred_language": "te"})
    assert upd_te.status_code == 200, upd_te.text
    assert upd_te.json()["preferred_language"] == "te"

    # 5. Unsupported language code still rejected
    bad_lang = client.patch("/api/v1/users/me", headers=_hdr(tok), json={"preferred_language": "zz"})
    assert bad_lang.status_code == 422, bad_lang.text


def test_offline_delayed_submission_preserves_provenance_and_idempotency(client, db_session):
    guest = client.post(
        "/api/v1/auth/guest",
        json={"full_name": "Offline Reporter", "preferred_language": "en"},
    ).json()
    tok = guest["access_token"]

    ward = db_session.query(Ward).first()
    assert ward is not None

    captured_at = (datetime.now(timezone.utc) - timedelta(minutes=45)).isoformat()
    idem_key = f"offline-idem-{uuid.uuid4().hex[:12]}"
    queue_id = f"q-offline-{uuid.uuid4().hex[:8]}"

    payload = {
        "category": "road_waterlogging",
        "title": "Delayed Offline Waterlogging Observation",
        "description": "Captured offline near Outer Ring Road service lane before network sync.",
        "ward_id": str(ward.id),
        "address_label": "Outer Ring Road, Bengaluru",
        "latitude": float(ward.latitude),
        "longitude": float(ward.longitude),
        "location_accuracy_meters": 22.5,
        "location_source": "manual",
        "map_x": float(ward.map_x),
        "map_y": float(ward.map_y),
        "consent_given": True,
        "submission_source": "OFFLINE_QUEUE",
        "idempotency_key": idem_key,
        "local_queue_id": queue_id,
        "client_captured_at": captured_at,
        "is_delayed_offline_submission": True,
        "user_reconfirmed": True,
        "original_kb": 420.0,
        "compressed_kb": 185.0,
    }

    first = client.post("/api/v1/reports", headers=_hdr(tok), json=payload)
    assert first.status_code == 201, first.text
    data = first.json()
    assert data["is_delayed_offline_submission"] is True
    assert data["observation_freshness_status"] == "DELAYED_OFFLINE_EVIDENCE"
    assert data["client_captured_at"] is not None

    meta = (
        db_session.query(OfflineSubmissionMetadata)
        .filter(OfflineSubmissionMetadata.local_queue_id == queue_id)
        .first()
    )
    assert meta is not None
    assert meta.is_delayed_evidence is True
    assert meta.delay_seconds >= 2600

    # Retrying with identical idempotency key returns the exact same report ID (no duplicate row)
    retry = client.post("/api/v1/reports", headers=_hdr(tok), json=payload)
    assert retry.status_code == 201, retry.text
    assert retry.json()["id"] == data["id"]


def test_assistant_and_decision_support_handle_geospatial_facility_properties(client, db_session):
    admin_login = _login(client, "admin.test@floodguard.demo", "AdminTestPass#2026")
    admin_hdr = _hdr(admin_login["access_token"])

    active_inc = (
        db_session.query(Incident)
        .filter(Incident.deleted_at.is_(None), Incident.status != "REJECTED")
        .first()
    )
    assert active_inc is not None

    suffix = uuid.uuid4().hex[:6]
    pub_hospital = GeospatialFeature(
        dataset_key=f"remediation_fac_{suffix}",
        source_feature_id=f"hosp_{suffix}",
        feature_type="critical_facility",
        name="Remediation Demo General Hospital",
        ward_id=active_inc.ward_id,
        latitude=float(active_inc.latitude) + 0.002,
        longitude=float(active_inc.longitude) + 0.002,
        geometry_type="Point",
        geometry_json={"type": "Point", "coordinates": [float(active_inc.longitude) + 0.002, float(active_inc.latitude) + 0.002]},
        properties_json={"category": "hospital", "is_restricted": False},
        source_crs="EPSG:4326",
    )
    restricted_substation = GeospatialFeature(
        dataset_key=f"remediation_fac_{suffix}",
        source_feature_id=f"sub_{suffix}",
        feature_type="critical_facility",
        name="SECRET_RESTRICTED_SUBSTATION_999",
        ward_id=active_inc.ward_id,
        latitude=float(active_inc.latitude) + 0.001,
        longitude=float(active_inc.longitude) + 0.001,
        geometry_type="Point",
        geometry_json={"type": "Point", "coordinates": [float(active_inc.longitude) + 0.001, float(active_inc.latitude) + 0.001]},
        properties_json={"category": "substation", "is_restricted": True},
        source_crs="EPSG:4326",
    )
    db_session.add(pub_hospital)
    db_session.add(restricted_substation)
    db_session.commit()

    try:
        # 1. Grounded Assistant facility query (previously raised AttributeError on .is_restricted/.category)
        assistant_res = client.post(
            "/api/v1/intelligence/assistant/query",
            headers=admin_hdr,
            json={"question": "Which hospitals or critical facilities are near active incidents?"},
        )
        assert assistant_res.status_code == 200, assistant_res.text
        body = assistant_res.json()
        assert "Remediation Demo General Hospital" in body["answer"]
        assert "SECRET_RESTRICTED_SUBSTATION_999" not in body["answer"]
        assert not any(
            "SECRET_RESTRICTED_SUBSTATION_999" in str(c) for c in body.get("citations", [])
        )

        # 2. Decision-support recommendations (previously raised AttributeError on .is_restricted/.category)
        rec_res = client.get(
            f"/api/v1/intelligence/incidents/{active_inc.id}/recommendations",
            headers=admin_hdr,
        )
        assert rec_res.status_code == 200, rec_res.text
        rec_json = rec_res.json()
        assert "recommendations" in rec_json
        assert "SECRET_RESTRICTED_SUBSTATION_999" not in str(rec_json)
    finally:
        db_session.delete(pub_hospital)
        db_session.delete(restricted_substation)
        db_session.commit()
