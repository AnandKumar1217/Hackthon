import pytest
from sqlalchemy import inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from app.models import CitizenReport, Ward
from app.services.priority_engine import compute_fpi_deterministic


def test_priority_engine_deterministic_and_overrides():
    res1 = compute_fpi_deterministic(
        life_safety_severity=80,
        potential_exposure=70,
        flood_intensity=60,
        critical_infra_impact=50,
        evidence_confidence=90,
    )
    res2 = compute_fpi_deterministic(
        life_safety_severity=80,
        potential_exposure=70,
        flood_intensity=60,
        critical_infra_impact=50,
        evidence_confidence=90,
    )
    assert res1.fpi_score == res2.fpi_score == 70
    assert res1.rank_band == "P2-Urgent"
    assert res1.emergency_override_applied is False

    # Low confidence must NOT suppress a credible life-safety report
    res_override = compute_fpi_deterministic(
        life_safety_severity=92,
        potential_exposure=40,
        flood_intensity=45,
        critical_infra_impact=50,
        evidence_confidence=15,
        credible_immediate_danger=True,
    )
    assert res_override.emergency_override_applied is True
    assert res_override.fpi_score >= 86
    assert res_override.rank_band == "P1-Immediate"

    # Invalid score inputs raise ValueError
    with pytest.raises(ValueError):
        compute_fpi_deterministic(
            life_safety_severity=120,
            potential_exposure=50,
            flood_intensity=50,
            critical_infra_impact=50,
            evidence_confidence=50,
        )


def test_database_migrations_constraints_and_rollback(db_session):
    inspector = inspect(db_session.bind)
    tables = set(inspector.get_table_names())
    expected_21 = {
        "users",
        "user_consents",
        "refresh_tokens",
        "wards",
        "departments",
        "teams",
        "citizen_reports",
        "media_assets",
        "incidents",
        "incident_reports",
        "incident_evidence",
        "ai_assessments",
        "risk_assessments",
        "assignments",
        "response_events",
        "official_complaints",
        "notifications",
        "audit_logs",
        "data_sources",
        "source_observations",
        "historical_hotspots",
    }
    assert expected_21.issubset(tables)

    # Check constraint rejects out-of-range latitude
    bad_report = CitizenReport(
        reference_code="FG-BAD-9999",
        reporter_display_name="Bad",
        category="road_waterlogging",
        title="Bad coords test",
        description="Should fail latitude check constraint",
        address_label="Invalid",
        latitude=120.0,
        longitude=77.6,
        map_x=100,
        map_y=100,
        consent_given=True,
    )
    db_session.add(bad_report)
    with pytest.raises((IntegrityError, DBAPIError)):
        db_session.commit()
    db_session.rollback()

    # Ensure rollback left DB clean
    count = db_session.execute(
        text("SELECT count(*) FROM citizen_reports WHERE reference_code = 'FG-BAD-9999'")
    ).scalar()
    assert count == 0


def test_spatial_nearby_query_returns_bengaluru_incidents(client):
    # Bellandur coordinates (12.9278, 77.6786)
    resp = client.get("/api/v1/incidents/nearby?lat=12.9278&lng=77.6786&radius_meters=5000")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["items"]) >= 1
    assert any(i["reference_code"] == "INC-BLR-2026-0101" for i in data["items"])
