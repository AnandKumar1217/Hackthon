# FLOODGUARD — Phase 2 Full-Stack Test & Verification Report

**Date:** 2026-12-08  
**Environment:** Windows (Node `v24.20.0`, npm `11.19.0`, Python `3.12.10`, PostgreSQL `16.2`, Chrome Headless WebGL)

---

## 1. Backend Automated Test Suite (Pytest + PostgreSQL 16)

- **Command:** `services\backend\.venv\Scripts\python.exe -m pytest -v`
- **Database:** Ephemeral PostgreSQL 16.2 (`pgserver`) migrated from scratch via `alembic upgrade head` and seeded with Bengaluru demonstration records.
- **Result:** **7 passed, 0 failed** (7.89s)
  1. `test_health_and_openapi_docs`: Verifies `GET /health` (`status: ok`, `database.connected: true`), `/docs`, `/redoc`, and `/api/v1/analytics/events`.
  2. `test_auth_registration_login_refresh_rotation_and_rbac`: Verifies registration, Argon2 login, invalid credentials `401`, refresh token rotation, refresh token reuse revocation, `401` unauthenticated guard, `403` citizen RBAC block on `/audit`, and `200` for `ADMIN`.
  3. `test_citizen_report_validation_idempotency_and_privacy`: Verifies coordinate range rejection (`422`), duplicate submission idempotency key deduplication, and `403` isolation preventing one citizen from reading another citizen's private report.
  4. `test_full_incident_lifecycle_merge_split_complaint_and_websocket`: Verifies authenticated WebSocket subscription + live `incident.created` push, verification, merge preserving linked reports, split creating independent incident, mandatory rejection reason (`400` on blank), team assignment, public response note reflection in citizen view, close/reopen with mandatory reasons, and honest Complaint Gateway `NOT_CONNECTED` (`503` without external reference ID).
  5. `test_priority_engine_deterministic_and_overrides`: Verifies deterministic FPI scoring (`0.30/0.25/0.20/0.15/0.10`), low-confidence non-suppression & emergency life-safety override (`P1-Immediate`), and out-of-range score `ValueError`.
  6. `test_database_migrations_constraints_and_rollback`: Verifies all 21 relational tables exist, PostgreSQL `CHECK` constraint `ck_report_lat_range` rejects invalid coordinates, and transaction rollback leaves DB clean.
  7. `test_spatial_nearby_query_returns_bengaluru_incidents`: Verifies `/api/v1/incidents/nearby` spatial radius filtering around Bellandur (`12.9278, 77.6786`).

---

## 2. Frontend & Shared Automated Checks

| Package / App | Command | Result |
|---|---|---|
| `@floodguard/shared` | `npm.cmd --workspace=@floodguard/shared test` | **PASSED** (4/4 Vitest unit tests) |
| `@floodguard/authority-dashboard` | `npm.cmd --workspace=@floodguard/authority-dashboard run build` | **PASSED** (`tsc --noEmit` + `vite build`, 2,214 modules) |
| `@floodguard/citizen-app` | `npm.cmd --workspace=@floodguard/citizen-app run typecheck` | **PASSED** (`tsc --noEmit`, 0 errors) |

---

## 3. Live Full-Stack Browser E2E Verification

Executed in headless Google Chrome against all three running services simultaneously (`http://localhost:8000` FastAPI + PostgreSQL 16, `http://localhost:5173` Authority Dashboard, `http://localhost:8082` Citizen Mobile App):

- **Health Check (`GET /health`):** `status: ok`, `database.connected: true`
- **Console / Page Errors:**
  - Citizen Mobile App (`:8082`): **0 errors**
  - Authority Command Dashboard (`:5173`): **0 errors**
- **Verified End-to-End Steps:**
  1. Authority JWT Login (`ananya.deshmukh@floodguard.demo`) & PostgreSQL state hydration.
  2. Citizen JWT Login (`aarav.sharma@citizen.demo`) & Home Dashboard load.
  3. Citizen flood report submission (`Phase2 Live DB Report Indiranagar`) persisted to PostgreSQL (`201 Created`).
  4. Authority Dashboard automatically received the new incident via authenticated WebSocket push (`incident.created`) without manual reload.
  5. Operator verified incident, assigned `South Zone Rapid Desilting Crew`, and saved public response note (`Persisted in Postgres: South Zone pump team dispatched.`).
  6. 3D Digital Twin rendered cleanly with the newly persisted incident marker and zero WebGL errors.
  7. Citizen App `Report Details` timeline updated via WebSocket + PostgreSQL with `Authority Acknowledgement Confirmed (Demo)` and the operator's response note.

---

## 4. Known Limitations

1. **Local PostGIS Extension:** Docker (`docker-compose.yml`) provides full `postgis/postgis:16-3.4` (`ST_DWithin` + `GIST` indexes), whereas Docker and system `psql` are not installed on this Windows host. Local testing ran against genuine PostgreSQL 16.2 via `pgserver`, where the spatial query layer uses the verified PostgreSQL Haversine fallback.
2. **In-Memory Rate Limiter & Single-Worker WebSockets:** `REDIS_URL` configuration is ready, while Phase 2 single-process dev runs use in-memory sliding-window rate limiting and in-process WebSocket fan-out.
3. **External Integrations & ML Deferred to Phase 3:** BBMP Sahaaya API, KSNDMC rain gauges, IMD Doppler radar, CCTV feeds, and IoT sensors remain explicitly disconnected (`NOT_CONNECTED` / `DISCONNECTED_NOT_INTEGRATED`). AI assessments remain heuristic advisory placeholders.
4. **Windows App Control Workarounds:** Root `package.json` aliases `rollup` to `@rollup/wasm-node`, and backend `requirements.txt` uses pure-Python `pg8000` + source-built pure-Python `SQLAlchemy 2.0.59` because local Windows Application Control blocks unsigned `.node`/`.pyd`/`.dll` binaries inside `node_modules`/`.venv`.
