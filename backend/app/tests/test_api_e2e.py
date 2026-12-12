import uuid


def _login(client, email: str, password: str) -> dict:
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


def _auth_header(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_health_and_openapi_docs(client):
    h = client.get("/health")
    assert h.status_code == 200
    body = h.json()
    assert body["status"] == "ok"
    assert body["database"]["connected"] is True

    docs = client.get("/docs")
    assert docs.status_code == 200
    redoc = client.get("/redoc")
    assert redoc.status_code == 200
    ev_resp = client.get("/api/v1/analytics/events")
    assert ev_resp.status_code == 200


def test_auth_registration_login_refresh_rotation_and_rbac(client):
    # Register new citizen
    reg_email = f"citizen.{uuid.uuid4().hex[:6]}@citizen.demo"
    r = client.post(
        "/api/v1/auth/register",
        json={
            "email": reg_email,
            "password": "SafePassword123",
            "full_name": "Meera Hegde",
            "preferred_language": "kn",
            "consent_given": True,
        },
    )
    assert r.status_code == 201
    session = r.json()
    assert session["user"]["role"] == "CITIZEN"

    # Invalid credentials rejected
    bad_login = client.post(
        "/api/v1/auth/login", json={"email": reg_email, "password": "wrong-password"}
    )
    assert bad_login.status_code == 401

    # Refresh token rotation works, and reusing old refresh token revokes session
    old_refresh = session["refresh_token"]
    ref = client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert ref.status_code == 200
    new_refresh = ref.json()["refresh_token"]
    assert new_refresh != old_refresh

    reused = client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert reused.status_code == 401

    # Citizen cannot access operator/admin audit logs or verify incidents
    unauth = client.get("/api/v1/audit")
    assert unauth.status_code == 401

    forbidden = client.get("/api/v1/audit", headers=_auth_header(session["access_token"]))
    assert forbidden.status_code == 403

    # Admin can access audit logs
    admin_sess = _login(client, "admin.test@floodguard.demo", "AdminTestPass#2026")
    ok_audit = client.get("/api/v1/audit", headers=_auth_header(admin_sess["access_token"]))
    assert ok_audit.status_code == 200


def test_citizen_report_validation_idempotency_and_privacy(client):
    cit_sess = _login(client, "aarav.sharma@citizen.demo", "DemoPass#2026")
    other_sess = _login(client, "priya.nair@citizen.demo", "DemoPass#2026")
    headers = _auth_header(cit_sess["access_token"])

    # Invalid coordinates rejected
    bad_coords = client.post(
        "/api/v1/reports",
        headers=headers,
        json={
            "category": "road_waterlogging",
            "title": "Invalid Coord Report",
            "description": "Should fail latitude range validation",
            "address_label": "Koramangala",
            "latitude": 99.5,
            "longitude": 77.6,
            "consent_given": True,
        },
    )
    assert bad_coords.status_code == 422

    # Valid submission with idempotency key
    idem_key = f"idem-{uuid.uuid4().hex}"
    payload = {
        "category": "drain_overflow",
        "title": "Phase 2 Test Drain Overflow",
        "description": "Water overflowing near Indiranagar 100ft Rd metro pillar.",
        "ward_code": "ward-080",
        "address_label": "100ft Road, Indiranagar",
        "latitude": 12.9719,
        "longitude": 77.6412,
        "consent_given": True,
        "idempotency_key": idem_key,
    }
    created1 = client.post("/api/v1/reports", headers=headers, json=payload)
    assert created1.status_code == 201
    created2 = client.post("/api/v1/reports", headers=headers, json=payload)
    assert created2.status_code == 201
    assert created1.json()["id"] == created2.json()["id"]

    # Another citizen cannot read private report details directly
    report_id = created1.json()["id"]
    private_denied = client.get(
        f"/api/v1/reports/{report_id}",
        headers=_auth_header(other_sess["access_token"]),
    )
    assert private_denied.status_code == 403


def test_full_incident_lifecycle_merge_split_complaint_and_websocket(client):
    cit_sess = _login(client, "aarav.sharma@citizen.demo", "DemoPass#2026")
    op_sess = _login(client, "ananya.deshmukh@floodguard.demo", "DemoPass#2026")
    cit_headers = _auth_header(cit_sess["access_token"])
    op_headers = _auth_header(op_sess["access_token"])

    # Connect authenticated WebSocket as operator and citizen
    with client.websocket_connect(f"/api/v1/ws?token={op_sess['access_token']}") as op_ws:
        welcome = op_ws.receive_json()
        assert welcome["type"] == "connection.established"

        # 1. Citizen submits two reports
        r1 = client.post(
            "/api/v1/reports",
            headers=cit_headers,
            json={
                "category": "road_waterlogging",
                "title": "WS Test Road Waterlogging A",
                "description": "Heavy pooling near Bellandur Gate.",
                "ward_code": "ward-150",
                "address_label": "Bellandur Gate",
                "latitude": 12.927,
                "longitude": 77.676,
                "consent_given": True,
            },
        )
        assert r1.status_code == 201
        inc1_id = r1.json()["incident_id"]

        ws_msg = op_ws.receive_json()
        assert ws_msg["type"] == "incident.created"
        assert ws_msg["payload"]["incident_id"] == inc1_id

    r2 = client.post(
        "/api/v1/reports",
        headers=cit_headers,
        json={
            "category": "road_waterlogging",
            "title": "WS Test Road Waterlogging B",
            "description": "Duplicate angle of pooling near Bellandur Gate.",
            "ward_code": "ward-150",
            "address_label": "Bellandur Gate South",
            "latitude": 12.9272,
            "longitude": 77.6763,
            "consent_given": True,
        },
    )
    assert r2.status_code == 201
    inc2_id = r2.json()["incident_id"]
    rep2_id = r2.json()["id"]

    # 2. Operator verifies inc1
    ver = client.post(
        f"/api/v1/incidents/{inc1_id}/review",
        headers=op_headers,
        json={"decision": "verify", "reason": "Corroborated by field report"},
    )
    assert ver.status_code == 200
    assert ver.json()["status"] == "VERIFIED"

    # 3. Merge inc2 into inc1
    merged = client.post(
        f"/api/v1/incidents/{inc1_id}/merge",
        headers=op_headers,
        json={"duplicate_incident_id": inc2_id},
    )
    assert merged.status_code == 200
    assert merged.json()["linked_report_count"] == 2

    # 4. Split rep2 back out
    split_resp = client.post(
        f"/api/v1/incidents/{inc1_id}/split",
        headers=op_headers,
        json={"report_id": rep2_id},
    )
    assert split_resp.status_code == 201
    split_inc_id = split_resp.json()["id"]

    # 5. Reject split_inc requires reason
    bad_rej = client.post(
        f"/api/v1/incidents/{split_inc_id}/review",
        headers=op_headers,
        json={"decision": "reject", "reason": "  "},
    )
    assert bad_rej.status_code == 400

    ok_rej = client.post(
        f"/api/v1/incidents/{split_inc_id}/review",
        headers=op_headers,
        json={"decision": "reject", "reason": "Duplicate outside flood corridor"},
    )
    assert ok_rej.status_code == 200
    assert ok_rej.json()["status"] == "REJECTED"

    # 6. Assign team to inc1
    teams = client.get("/api/v1/teams", headers=op_headers).json()
    avail_team = next(t for t in teams if t["status"] == "available")
    assigned = client.post(
        f"/api/v1/incidents/{inc1_id}/assign",
        headers=op_headers,
        json={"team_id": avail_team["id"], "notes": "Dispatching dewatering crew"},
    )
    assert assigned.status_code == 200
    assert assigned.json()["status"] == "ASSIGNED"

    # 7. Add response note & check citizen timeline
    note_resp = client.post(
        f"/api/v1/incidents/{inc1_id}/events",
        headers=op_headers,
        json={"title": "Crew On-Site", "description": "Pump running at 100%", "is_public_to_citizen": True},
    )
    assert note_resp.status_code == 201

    inc_detail = client.get(f"/api/v1/incidents/{inc1_id}", headers=cit_headers).json()
    assert any(ev["description"] == "Pump running at 100%" for ev in inc_detail["events"])

    # 8. Close & Reopen with mandatory reasons
    closed = client.post(
        f"/api/v1/incidents/{inc1_id}/close",
        headers=op_headers,
        json={"reason": "Water receded completely"},
    )
    assert closed.status_code == 200
    assert closed.json()["status"] == "CLOSED"

    reopened = client.post(
        f"/api/v1/incidents/{inc1_id}/reopen",
        headers=op_headers,
        json={"reason": "Fresh rain surge reported"},
    )
    assert reopened.status_code == 200
    assert reopened.json()["status"] == "REOPENED"

    # 9. Complaint Gateway honest NOT_CONNECTED test
    pkg = client.post(
        "/api/v1/complaints/prepare",
        headers=op_headers,
        json={
            "incident_id": inc1_id,
            "department_code": "BBMP_SWD",
            "title": "Culvert Desilting Work Order",
            "summary": "Prepared packet for BBMP SWD assisted filing.",
        },
    )
    assert pkg.status_code == 201
    assert pkg.json()["integration_status"] == "NOT_CONNECTED"

    submit_unconnected = client.post(
        f"/api/v1/complaints/{pkg.json()['id']}/submit",
        headers=op_headers,
        json={},
    )
    assert submit_unconnected.status_code == 503
