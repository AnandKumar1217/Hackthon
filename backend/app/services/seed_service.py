from datetime import datetime, timedelta, timezone
import base64
import hashlib
import os
from pathlib import Path
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import (
    Assignment,
    AuditLog,
    CitizenReport,
    DataSource,
    Department,
    HistoricalHotspot,
    Incident,
    IncidentEvidence,
    IncidentReport,
    MediaAsset,
    Notification,
    OfficialComplaint,
    ResponseEvent,
    SourceObservation,
    Team,
    User,
    UserConsent,
    UserRole,
    Ward,
)
from app.services.incident_service import build_initial_assessments, fuzz_public_coordinate
from app.intelligence.models.registry import ensure_model_registry_seeded
from app.integrations.registry import ensure_phase4_registry_seeded
from app.simulation.service import ensure_default_scenarios_seeded


def _mins_ago(m: int) -> datetime:
    return datetime.now(timezone.utc) - timedelta(minutes=m)


_SEED_ASSETS_DIR = Path(__file__).resolve().parent.parent / "seed_assets"


def _load_seed_photo(filename: str) -> tuple[str, str, int]:
    """Load a bundled real JPEG from `seed_assets/` as (data_uri, sha256_hex, byte_size)."""
    path = _SEED_ASSETS_DIR / filename
    raw = path.read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:image/jpeg;base64,{b64}", sha, len(raw)


def seed_bengaluru_demo_data(db: Session) -> dict[str, int]:
    """
    Idempotently seeds synthetic Bengaluru demonstration data.
    Never creates a hardcoded production ADMIN account (use seed_admin CLI with env vars).
    """
    existing_wards = db.scalars(select(Ward)).all()
    if existing_wards:
        return {"already_seeded": 1}

    wards_data = [
        ("ward-150", "Bellandur", "Mahadevapura", 150, 148000, 91, 94, 12.9279, 77.6762, 740, 640, 882, 30),
        ("ward-151", "Koramangala 4th Block", "South", 151, 94000, 86, 88, 12.9352, 77.6245, 550, 615, 889, 35),
        ("ward-174", "HSR Layout (Sector 1–3)", "Bommanahalli", 174, 112000, 82, 84, 12.9121, 77.6446, 610, 745, 886, 35),
        ("ward-175", "Bommanahalli / Silk Board", "Bommanahalli", 175, 129000, 89, 90, 12.9177, 77.6238, 520, 730, 885, 30),
        ("ward-085", "Dodda Nekkundi / Marathahalli", "Mahadevapura", 85, 136000, 84, 85, 12.9592, 77.6974, 810, 500, 891, 40),
        ("ward-084", "Whitefield / Hagadur", "Mahadevapura", 84, 121000, 75, 76, 12.9698, 77.7499, 905, 455, 902, 45),
        ("ward-080", "Indiranagar / Domlur", "East", 80, 87000, 64, 67, 12.9719, 77.6412, 625, 440, 906, 45),
        ("ward-021", "Hebbal / Manyata Corridor", "Yelahanka", 21, 108000, 79, 81, 13.0358, 77.5970, 465, 195, 912, 40),
        ("ward-110", "Sampangi Rama Nagar / KR Circle", "East", 110, 74000, 71, 73, 12.9756, 77.5867, 420, 425, 918, 35),
        ("ward-045", "Malleshwaram", "West", 45, 78000, 49, 52, 13.0031, 77.5643, 320, 315, 929, 50),
    ]
    ward_by_code: dict[str, Ward] = {}
    for code, name, zone, num, pop, vuln, drain, lat, lng, mx, my, elev, sla in wards_data:
        w = Ward(
            code=code,
            name=name,
            zone=zone,
            ward_number=num,
            population_estimate=pop,
            vulnerability_index=vuln,
            drainage_bottleneck_score=drain,
            latitude=lat,
            longitude=lng,
            map_x=mx,
            map_y=my,
            elevation_meters=elev,
            sla_target_minutes=sla,
        )
        db.add(w)
        ward_by_code[code] = w

    depts_data = [
        ("BBMP_SWD", "BBMP Stormwater Drain Division", "BBMP SWD", "Rajakaluve clearing, lake sluice coordination, heavy pumping", 35, False),
        ("BBMP_ROADS", "BBMP Road Infrastructure & Lakes", "BBMP Roads", "Carriageway dewatering, pothole safety cones, culvert opening", 45, False),
        ("BWSSB", "Bangalore Water Supply & Sewerage Board", "BWSSB", "Sanitary manhole overflow containment & jetting", 45, False),
        ("BTP_TRAFFIC", "Bengaluru Traffic Police", "BTP Traffic", "Underpass barricading, traffic diversion & stranded vehicle clearance", 20, False),
        ("BESCOM", "BESCOM Electrical Safety", "BESCOM", "Transformer isolation, downed line safety during waterlogging", 25, False),
        ("SDRF_FIRE", "Karnataka Fire & SDRF Rescue", "SDRF / Fire", "Basement evacuation, boat rescue, life-safety emergencies", 20, False),
    ]
    dept_by_code: dict[str, Department] = {}
    for code, name, short, resp, sla, verified in depts_data:
        d = Department(
            code=code,
            name=name,
            short_name=short,
            responsibilities=resp,
            sla_minutes=sla,
            official_mapping_verified=verified,
        )
        db.add(d)
        dept_by_code[code] = d

    db.flush()

    teams_data = [
        ("team-qrt-1", "Mahadevapura Pump Unit Alpha", "BBMP_SWD", "KA-01-G-4412", 6, ["2x 15HP Dewatering Pumps", "Desilting Grapple"], "ward-150", "on_site", 12.9278, 77.6786, 735, 632),
        ("team-qrt-2", "South Zone Rapid Desilting Crew", "BBMP_SWD", "KA-01-G-4890", 5, ["Vacuum Jetting Truck", "10HP Portable Pump"], "ward-151", "available", 12.9352, 77.6245, 562, 602),
        ("team-btp-1", "BTP Silk Board Traffic Unit", "BTP_TRAFFIC", "KA-01-P-2219", 4, ["Waterproof Cones", "Diversion Signage"], "ward-175", "dispatched", 12.9175, 77.6235, 526, 718),
        ("team-sdrf-1", "SDRF Urban Flood Rescue Bravo", "SDRF_FIRE", "KA-01-F-0911", 8, ["Inflatable Rescue Boat", "High-Capacity Pump"], "ward-110", "available", 12.9756, 77.5867, 435, 440),
        ("team-roads-1", "ORR Roads Emergency Crew 3", "BBMP_ROADS", "KA-03-G-7731", 5, ["Culvert Breaker", "Submersible Pump"], "ward-085", "available", 12.9592, 77.6974, 795, 515),
        ("team-bescom-1", "BESCOM East Monsoon Safety Squad", "BESCOM", "KA-03-E-3108", 4, ["Insulated Boom", "Feeder Isolation Gear"], "ward-080", "available", 12.9719, 77.6412, 615, 458),
    ]
    team_by_code: dict[str, Team] = {}
    for code, name, dcode, veh, size, equip, wcode, st, lat, lng, mx, my in teams_data:
        t = Team(
            code=code,
            name=name,
            department_id=dept_by_code[dcode].id,
            department_code=dcode,
            vehicle_id=veh,
            crew_size=size,
            equipment=equip,
            base_ward_id=ward_by_code[wcode].id,
            status=st,
            latitude=lat,
            longitude=lng,
            map_x=mx,
            map_y=my,
        )
        db.add(t)
        team_by_code[code] = t

    hotspots_data = [
        ("hs-1", "Bellandur EcoSpace – ORR Slip Road", "ward-150", 12.9275, 77.6791, 745, 642, 24, 68, "Bellandur–Varthur rajakaluve constriction at ORR culvert", "Box culvert widening + permanent 25HP sump bypass", "critical"),
        ("hs-2", "Central Silk Board Junction Loop", "ward-175", 12.9175, 77.6235, 522, 732, 29, 55, "Convergence of HSR & Madiwala runoff into narrow grade drain", "Metro-corridor storm interceptor & real-time BTP diversion", "critical"),
        ("hs-3", "Koramangala 4th Block – Sony World Junction", "ward-151", 12.9355, 77.6251, 552, 615, 19, 48, "Low-lying valley bowl + silt accumulation in primary SWD", "Pre-monsoon silt trap clearance & check-valve retrofits", "high"),
        ("hs-4", "KR Circle Railway Underpass", "ward-110", 12.9756, 77.5867, 418, 428, 14, 115, "Steep grade separator bowl with pump trip risk during outages", "Dual-power auto-pump + automated boom barrier warning", "critical"),
        ("hs-5", "Manyata Tech Park Gate 1 – Hebbal SWD", "ward-021", 13.0451, 77.6194, 468, 196, 16, 52, "Nagawara lake surplus channel surcharge", "Retaining wall reinforcement & upstream retention basin", "high"),
        ("hs-6", "Marathahalli Bridge – Spice Garden Stretch", "ward-085", 12.9592, 77.6974, 812, 502, 15, 42, "Service road shoulder blockage & utility duct crossings", "Shoulder grate widening & weekly debris sweeping", "medium"),
    ]
    for code, name, wcode, lat, lng, mx, my, ev5, depth, cause, mit, tier in hotspots_data:
        db.add(
            HistoricalHotspot(
                code=code,
                name=name,
                ward_id=ward_by_code[wcode].id,
                latitude=lat,
                longitude=lng,
                map_x=mx,
                map_y=my,
                events_last_5_years=ev5,
                avg_peak_depth_cm=depth,
                primary_cause=cause,
                recommended_mitigation=mit,
                risk_tier=tier,
            )
        )

    # Demo users (non-admin demo accounts; admin must be provisioned via seed-admin + env vars)
    demo_pw = hash_password("DemoPass#2026")
    citizen1 = User(
        email="aarav.sharma@citizen.demo",
        phone="+91 98450 11223",
        full_name="Aarav Sharma",
        password_hash=demo_pw,
        role=UserRole.CITIZEN,
        ward_id=ward_by_code["ward-151"].id,
        preferred_language="en",
        is_verified_reporter=True,
    )
    citizen2 = User(
        email="priya.nair@citizen.demo",
        phone="+91 99001 44556",
        full_name="Priya Nair",
        password_hash=demo_pw,
        role=UserRole.CITIZEN,
        ward_id=ward_by_code["ward-150"].id,
        preferred_language="en",
        is_verified_reporter=True,
    )
    operator1 = User(
        email="ananya.deshmukh@floodguard.demo",
        full_name="Ananya Deshmukh, IAS",
        password_hash=demo_pw,
        role=UserRole.OPERATOR,
        department_id=dept_by_code["BBMP_SWD"].id,
        assigned_zones=["All Zones"],
    )
    responder1 = User(
        email="karthik.gowda@floodguard.demo",
        full_name="Karthik Gowda",
        password_hash=demo_pw,
        role=UserRole.RESPONDER,
        department_id=dept_by_code["BBMP_SWD"].id,
        assigned_zones=["Mahadevapura", "East"],
    )
    db.add_all([citizen1, citizen2, operator1, responder1])
    db.flush()

    db.add(UserConsent(user_id=citizen1.id, consent_type="flood_reporting_terms", granted=True))
    db.add(UserConsent(user_id=citizen2.id, consent_type="flood_reporting_terms", granted=True))

    # Data sources
    ds_citizen = DataSource(
        code="ds-citizen",
        name="FLOODGUARD Citizen Mobile Stream",
        provider="FLOODGUARD Citizen App (PostgreSQL + WebSocket)",
        category="Citizen Crowdsource",
        connection_state="LIVE_CONNECTED",
        last_sync_label="Connected · Live stream",
        coverage_note="Live citizen reports persisted to PostgreSQL and broadcast via WebSockets",
        honesty_disclosure="Citizen submissions include GPS coordinates, timestamps, and live-camera evidence.",
    )
    ds_ksndmc = DataSource(
        code="ds-ksndmc",
        name="KSNDMC Telemetric Rain Gauge Network",
        provider="Karnataka State Natural Disaster Monitoring Centre",
        category="Weather",
        connection_state="DISCONNECTED_NOT_INTEGRATED",
        last_sync_label="Not connected",
        coverage_note="Phase 3 integration boundary for 15-minute ward rainfall telemetry",
        honesty_disclosure="No live KSNDMC telemetry feed is connected.",
    )
    ds_imd = DataSource(
        code="ds-imd",
        name="IMD Doppler Weather Radar (Bengaluru)",
        provider="India Meteorological Department",
        category="Weather",
        connection_state="DISCONNECTED_NOT_INTEGRATED",
        last_sync_label="Not connected",
        coverage_note="Phase 3 integration boundary for nowcast precipitation polygons",
        honesty_disclosure="Forecast banners represent simulated demonstration advisories.",
    )
    ds_cctv = DataSource(
        code="ds-cctv",
        name="BBMP / Safe City Junction CCTV Feeds",
        provider="Bengaluru Traffic & Municipal Camera Grid",
        category="CCTV",
        connection_state="DISCONNECTED_NOT_INTEGRATED",
        last_sync_label="Not connected",
        coverage_note="No live municipal camera feeds ingested",
        honesty_disclosure="CCTV integration is not connected.",
    )
    ds_iot = DataSource(
        code="ds-iot",
        name="Rajakaluve Ultrasonic Water-Level Sensors",
        provider="Municipal IoT Telemetry (Planned)",
        category="IoT Sensors",
        connection_state="DISCONNECTED_NOT_INTEGRATED",
        last_sync_label="Not connected",
        coverage_note="Hardware telemetry gateway deferred to Phase 3",
        honesty_disclosure="No physical IoT water-level gauges are connected.",
    )
    db.add_all([ds_citizen, ds_ksndmc, ds_imd, ds_cctv, ds_iot])
    db.flush()

    db.add(
        SourceObservation(
            data_source_id=ds_ksndmc.id,
            ward_id=ward_by_code["ward-150"].id,
            metric_name="simulated_rainfall_mm_hr",
            metric_value=54.0,
            unit="mm/hr",
            is_simulated=True,
        )
    )

    # Seed Bengaluru Monsoon Incidents & Reports (10 realistic incidents, 11 reports)
    seed_incidents_spec = [
        ("INC-BLR-2026-0101", "Bellandur ORR EcoSpace Culvert Overflow", "Severe rajakaluve surcharge spilling across ORR slip road at EcoSpace Gate 2.", "lake_swd_breach", "critical", "RESPONSE_IN_PROGRESS", "ward-150", "ORR Slip Road, EcoSpace Gate 2, Bellandur", 12.9278, 77.6786, 742, 642, "BBMP_SWD", 48),
        ("INC-BLR-2026-0102", "Silk Board Service Loop Underpass Submersion", "Rapid water accumulation in Hosur Road service loop causing stalled vehicles.", "underpass_submersion", "critical", "ASSIGNED", "ward-175", "Silk Board Junction Service Loop, Hosur Rd", 12.9175, 77.6235, 521, 731, "BTP_TRAFFIC", 31),
        ("INC-BLR-2026-0103", "Koramangala 4th Block Sony World Drain Backflow", "Verified stormwater drain overflow at 80ft Road junction; awaiting crew dispatch.", "drain_overflow", "high", "VERIFIED", "ward-151", "80 Feet Road, Sony World Signal, Koramangala", 12.9355, 77.6251, 551, 614, "BBMP_SWD", 24),
        ("INC-BLR-2026-0104", "HSR Sector 2 Residential Basement Inflow", "Stormwater entering residential basement ramp on 27th Main Road.", "basement_flooding", "high", "REPORTED", "ward-174", "27th Main Road, Sector 2, HSR Layout", 12.9114, 77.6461, 612, 748, "SDRF_FIRE", 16),
        ("INC-BLR-2026-0105", "Manyata Gate 1 Service Lane Waterlogging", "Carriageway stagnation near Nagawara flyover ramp slowing morning buses.", "road_waterlogging", "medium", "REPORTED", "ward-021", "Outer Ring Road, Manyata Gate 1, Nagawara", 13.0451, 77.6194, 472, 194, "BBMP_ROADS", 11),
        ("INC-BLR-2026-0106", "KR Circle Railway Underpass Water Rise", "Water pooling inside KR Circle underpass grade separator; motorists advised to divert.", "underpass_submersion", "critical", "VERIFIED", "ward-110", "KR Circle Underpass, Nrupathunga Rd", 12.9756, 77.5867, 420, 425, "BTP_TRAFFIC", 19),
        ("INC-BLR-2026-0107", "Marathahalli Bridge Service Road Stagnation", "Blocked shoulder grates causing knee-deep water near Spice Garden bus stop.", "road_waterlogging", "high", "UNDER_REVIEW", "ward-085", "Marathahalli Bridge Service Rd, Spice Garden", 12.9592, 77.6974, 810, 500, "BBMP_ROADS", 14),
        ("INC-BLR-2026-0108", "Whitefield ITPL Main Road Fallen Tree & Drain Block", "Uprooted avenue tree blocking one lane and obstructing stormwater grate.", "tree_fall_flooding", "high", "ASSIGNED", "ward-084", "ITPL Main Road, Brookefield, Whitefield", 12.9698, 77.7499, 905, 455, "BESCOM", 27),
        ("INC-BLR-2026-0109", "Malleshwaram 8th Cross Curbside Waterlogging", "Shallow gutter overflow along 8th Cross; passable with caution.", "drain_overflow", "low", "REPORTED", "ward-045", "8th Cross Road, Malleshwaram", 13.0031, 77.5643, 320, 315, "BBMP_SWD", 8),
        ("INC-BLR-2026-0110", "Indiranagar 12th Main Fallen Branch & Grate Blockage", "Fallen limb obstructing storm grate cleared by crew; drainage restored.", "tree_fall_flooding", "low", "RESOLVED", "ward-080", "12th Main Road, HAL 2nd Stage, Indiranagar", 12.9711, 77.6419, 626, 441, "BESCOM", 115),
    ]

    inc_by_ref: dict[str, Incident] = {}
    for ref, title, summary, cat, sev, st, wcode, addr, lat, lng, mx, my, dept, mins in seed_incidents_spec:
        w = ward_by_code[wcode]
        inc = Incident(
            reference_code=ref,
            title=title,
            summary=summary,
            category=cat,
            severity=sev,
            status=st,
            ward_id=w.id,
            address_label=addr,
            latitude=lat,
            longitude=lng,
            public_latitude=fuzz_public_coordinate(lat),
            public_longitude=fuzz_public_coordinate(lng),
            map_x=mx,
            map_y=my,
            elevation_meters=w.elevation_meters,
            recommended_department_code=dept,
            jurisdiction_confidence=0.91,
            jurisdiction_requires_verification=False,
            is_demo_data=False,
            created_at=_mins_ago(mins),
            updated_at=_mins_ago(max(1, mins - 5)),
        )
        db.add(inc)
        db.flush()
        build_initial_assessments(db, incident=inc, ward=w, severity=sev, category=cat)
        inc_by_ref[ref] = inc

    reports_spec = [
        ("FG-REP-2026-1041", citizen1, "INC-BLR-2026-0101", "lake_swd_breach", "Bellandur ORR EcoSpace Service Road Inundated", "Knee-deep runoff spilling across ORR slip road near EcoSpace gate.", "ward-150", "ORR Slip Road, EcoSpace Gate 2, Bellandur", 12.9275, 77.6791, 744, 643, 48, "RESPONSE_IN_PROGRESS", "flood_04.jpg"),
        ("FG-REP-2026-1042", citizen2, "INC-BLR-2026-0101", "road_waterlogging", "Traffic backed up due to Bellandur drain spill", "Same stretch near EcoSpace culvert overflowing toward Bellandur junction.", "ward-150", "Bellandur Main Drain Culvert, ORR", 12.9281, 77.6782, 738, 639, 36, "RESPONSE_IN_PROGRESS", "flood_01.jpg"),
        ("FG-REP-2026-1043", citizen1, "INC-BLR-2026-0102", "underpass_submersion", "Silk Board Service Underpass Water Rising Rapidly", "Water rising at service loop entry; vehicles turning back.", "ward-175", "Silk Board Junction Service Loop, Hosur Rd", 12.9175, 77.6235, 521, 731, 31, "ASSIGNED", "flood_02.jpg"),
        ("FG-REP-2026-1044", citizen1, "INC-BLR-2026-0103", "drain_overflow", "Koramangala 4th Block 80ft Road Drain Backflow", "Stormwater drain near Sony World junction backing up onto footpath.", "ward-151", "80 Feet Road, Sony World Signal, Koramangala", 12.9355, 77.6251, 551, 614, 24, "VERIFIED", "flood_04.jpg"),
        ("FG-REP-2026-1045", citizen2, "INC-BLR-2026-0104", "basement_flooding", "HSR Sector 2 Apartment Basement Entry Flooded", "Runoff entering B1 parking ramp on 27th Main Road.", "ward-174", "27th Main Road, Sector 2, HSR Layout", 12.9114, 77.6461, 612, 748, 16, "REPORTED", "flood_04.jpg"),
        ("FG-REP-2026-1046", citizen2, "INC-BLR-2026-0105", "road_waterlogging", "Manyata Tech Park Gate 1 Service Lane Stagnation", "Moderate waterlogging in outer lane slowing bus exits.", "ward-021", "Outer Ring Road, Manyata Gate 1, Nagawara", 13.0451, 77.6194, 472, 194, 11, "REPORTED", "flood_04.jpg"),
        ("FG-REP-2026-1047", citizen1, "INC-BLR-2026-0106", "underpass_submersion", "KR Circle Underpass Submerged After Downpour", "Deep waterlogging at KR Circle railway underpass; barricades needed.", "ward-110", "KR Circle Underpass, Nrupathunga Rd", 12.9756, 77.5867, 420, 425, 19, "VERIFIED", "flood_01.jpg"),
        ("FG-REP-2026-1048", citizen2, "INC-BLR-2026-0107", "road_waterlogging", "Marathahalli Service Road Knee-Deep Water", "Service road near Spice Garden completely waterlogged.", "ward-085", "Marathahalli Bridge Service Rd, Spice Garden", 12.9592, 77.6974, 810, 500, 14, "UNDER_REVIEW", "flood_04.jpg"),
        ("FG-REP-2026-1049", citizen1, "INC-BLR-2026-0108", "tree_fall_flooding", "Fallen Tree Blocking ITPL Main Road & Drain", "Large tree branch fell across left lane and clogged stormwater drain.", "ward-084", "ITPL Main Road, Brookefield, Whitefield", 12.9698, 77.7499, 905, 455, 27, "ASSIGNED", "flood_03.jpg"),
        ("FG-REP-2026-1050", citizen2, "INC-BLR-2026-0109", "drain_overflow", "Malleshwaram 8th Cross Drain Overflow", "Curbside water stagnation near 8th Cross bus stop.", "ward-045", "8th Cross Road, Malleshwaram", 13.0031, 77.5643, 320, 315, 8, "REPORTED", "flood_04.jpg"),
        ("FG-REP-2026-1051", citizen2, "INC-BLR-2026-0110", "tree_fall_flooding", "Indiranagar 12th Main Fallen Branch Blocking Culvert", "Branch collapsed across storm grate; cleared after crew visit.", "ward-080", "12th Main Road, HAL 2nd Stage, Indiranagar", 12.9711, 77.6419, 626, 441, 115, "RESOLVED", "flood_03.jpg"),
    ]
    for rref, usr, iref, cat, title, desc, wcode, addr, lat, lng, mx, my, mins, rst, photo_file in reports_spec:
        rep = CitizenReport(
            reference_code=rref,
            reporter_user_id=usr.id,
            reporter_display_name=usr.full_name,
            category=cat,
            title=title,
            description=desc,
            ward_id=ward_by_code[wcode].id,
            address_label=addr,
            latitude=lat,
            longitude=lng,
            location_accuracy_meters=14.0,
            location_source="gps",
            map_x=mx,
            map_y=my,
            consent_given=True,
            submission_source="citizen_app",
            report_status=rst,
            reported_at=_mins_ago(mins),
            updated_at=_mins_ago(max(1, mins - 4)),
        )
        db.add(rep)
        db.flush()
        inc = inc_by_ref[iref]
        db.add(IncidentReport(incident_id=inc.id, report_id=rep.id, link_reason="primary_report"))
        data_uri, sha_hex, byte_sz = _load_seed_photo(photo_file)
        asset = MediaAsset(
            report_id=rep.id,
            uploaded_by_user_id=usr.id,
            media_type="photo",
            mime_type="image/jpeg",
            byte_size=byte_sz,
            storage_backend="local",
            inline_data_uri=data_uri,
            evidence_sha256=sha_hex,
            capture_source="live_camera",
            caption=f"Live field photo — {addr}",
            is_simulated_asset=False,
        )
        db.add(asset)
        db.flush()
        db.add(
            IncidentEvidence(
                incident_id=inc.id,
                media_asset_id=asset.id,
                source_report_id=rep.id,
                evidence_type="photo",
                caption=asset.caption,
                added_by_role="CITIZEN",
            )
        )
        db.add(
            ResponseEvent(
                incident_id=inc.id,
                report_id=rep.id,
                actor_user_id=usr.id,
                actor_name=usr.full_name,
                actor_role="CITIZEN",
                event_type="report_submitted",
                title="Citizen Report Submitted",
                description=f"Submitted report {rref} at {addr}.",
                is_public_to_citizen=True,
                created_at=_mins_ago(mins),
            )
        )

    # Active Assignments & Complaint Package
    inc101 = inc_by_ref["INC-BLR-2026-0101"]
    inc102 = inc_by_ref["INC-BLR-2026-0102"]
    team_qrt1 = team_by_code["team-qrt-1"]
    team_btp1 = team_by_code["team-btp-1"]
    team_qrt1.active_incident_id = inc101.id
    team_btp1.active_incident_id = inc102.id

    db.add(
        Assignment(
            incident_id=inc101.id,
            team_id=team_qrt1.id,
            department_code="BBMP_SWD",
            assigned_by_user_id=operator1.id,
            assigned_by_name=operator1.full_name,
            eta_minutes=8,
            status="active",
            notes="Deploy 2x 15HP dewatering pumps at EcoSpace culvert mouth.",
            assigned_at=_mins_ago(32),
        )
    )
    db.add(
        Assignment(
            incident_id=inc102.id,
            team_id=team_btp1.id,
            department_code="BTP_TRAFFIC",
            assigned_by_user_id=operator1.id,
            assigned_by_name=operator1.full_name,
            eta_minutes=6,
            status="active",
            notes="Barricade Silk Board service loop and divert to flyover ramp.",
            assigned_at=_mins_ago(18),
        )
    )

    db.add(
        OfficialComplaint(
            incident_id=inc101.id,
            package_reference="CMP-PKG-2026-8834",
            external_reference_id=None,
            gateway_name="BBMP Sahaaya (Not Connected)",
            integration_status="NOT_CONNECTED",
            department_code="BBMP_SWD",
            title="Prepared Culvert Desilting & Pump Deployment Package — EcoSpace ORR",
            summary="Structured work-order packet prepared for operator review. External government gateway is not connected.",
            evidence_count=2,
            status="PREPARED",
            created_by_name=operator1.full_name,
        )
    )

    db.add(
        ResponseEvent(
            incident_id=inc101.id,
            actor_user_id=operator1.id,
            actor_name=operator1.full_name,
            actor_role="OPERATOR",
            event_type="verified",
            title="Incident Verified by Operations Center",
            description="Verified with 2 corroborating citizen reports; Pump Unit Alpha on site.",
            is_public_to_citizen=True,
            created_at=_mins_ago(38),
        )
    )

    db.add_all(
        [
            Notification(
                recipient_scope="all",
                category="advisory_forecast",
                severity="high",
                title="Simulated Weather Advisory: South & East Bengaluru",
                message="DEMONSTRATION ADVISORY: Simulated 45–65 mm/hr rainfall over Bellandur & Koramangala. Avoid low-lying underpasses.",
                ward_id=ward_by_code["ward-150"].id,
                is_forecast_advisory=True,
                created_at=_mins_ago(35),
            ),
            Notification(
                recipient_user_id=citizen1.id,
                recipient_scope="citizen",
                category="confirmed_incident",
                severity="critical",
                title="Confirmed Incident: Silk Board Service Underpass",
                message="Verified waterlogging in Silk Board service loop. BTP Traffic diversion active (Demo).",
                ward_id=ward_by_code["ward-175"].id,
                incident_id=inc102.id,
                is_forecast_advisory=False,
                created_at=_mins_ago(18),
            ),
        ]
    )

    db.add(
        AuditLog(
            actor_user_id=operator1.id,
            actor_name=operator1.full_name,
            actor_role="OPERATOR",
            action="DEMO_SEED_INITIALIZED",
            target_id="BENGALURU_DEMO",
            details="Seeded synthetic Bengaluru wards, incidents, reports, teams, and data source disclosures.",
        )
    )

    db.commit()
    ensure_model_registry_seeded(db)
    ensure_phase4_registry_seeded(db)
    ensure_default_scenarios_seeded(db)
    return {"wards": len(ward_by_code), "incidents": len(inc_by_ref), "reports": len(reports_spec)}


def seed_admin_from_env(db: Session) -> User:
    email = os.getenv("SEED_ADMIN_EMAIL", "").strip()
    password = os.getenv("SEED_ADMIN_PASSWORD", "").strip()
    full_name = os.getenv("SEED_ADMIN_NAME", "FLOODGUARD System Administrator").strip()
    if not email or not password:
        raise RuntimeError(
            "SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD environment variables are required to run seed-admin."
        )
    if len(password) < 8:
        raise RuntimeError("SEED_ADMIN_PASSWORD must be at least 8 characters.")

    existing = db.scalar(select(User).where(User.email == email.lower()))
    if existing:
        existing.role = UserRole.ADMIN
        existing.password_hash = hash_password(password)
        existing.is_active = True
        db.commit()
        return existing

    admin = User(
        email=email.lower(),
        full_name=full_name,
        password_hash=hash_password(password),
        role=UserRole.ADMIN,
        assigned_zones=["All Zones"],
        is_active=True,
    )
    db.add(admin)
    db.add(
        AuditLog(
            actor_name="CLI seed-admin",
            actor_role="SYSTEM",
            action="ADMIN_PROVISIONED",
            target_id=email.lower(),
            details="Provisioned admin user from environment variables.",
        )
    )
    db.commit()
    db.refresh(admin)
    return admin
