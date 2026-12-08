# FLOODGUARD — Phase 2 Architecture & Full-Stack Blueprint

> **Tagline:** Predict. Understand. Prioritize. Respond. Prevent.  
> **Initial Focus:** Bengaluru, India  
> **Scope:** Phase 0 (Foundation) + Phase 1 (UI/UX & 3D Digital Twin) + Phase 2 (Production-Oriented Modular Monolith Backend, PostgreSQL/PostGIS, RBAC & WebSockets)

---

## 1. Monorepo Architecture

```text
floodguard/
├── docker-compose.yml            # PostGIS 16 + Redis 7 + FastAPI backend
├── package.json                  # npm workspaces root + Rollup WASM alias
├── tsconfig.base.json
├── apps/
│   ├── citizen-app/              # React Native + Expo + TypeScript (11 screens, 5-tab nav)
│   └── authority-dashboard/      # React + TypeScript + Vite + Three.js (18 views + 3D Twin)
├── packages/
│   ├── design-system/            # Cross-platform design tokens & web CSS variables
│   └── shared/                   # Domain types, ApiClient, ApiFloodGuardService, MockFloodGuardService
├── services/
│   └── backend/                  # FastAPI Modular Monolith + SQLAlchemy 2.0 + Alembic + PostgreSQL
│       ├── alembic/              # Database migrations (0001_initial_schema.py)
│       ├── app/
│       │   ├── main.py           # FastAPI entrypoint, CORS, /health, OpenAPI /docs & /redoc
│       │   ├── cli.py            # seed-demo & env-var-driven seed-admin CLI
│       │   ├── core/             # config, database, security (Argon2 + JWT), dependencies, rate_limit, storage
│       │   ├── models/           # 21 SQLAlchemy 2.0 ORM tables
│       │   ├── schemas/          # Pydantic v2 validation & response contracts
│       │   ├── services/         # priority_engine.py, incident_service.py, seed_service.py, ws_manager.py
│       │   ├── api/v1/           # 13 REST + WebSocket endpoint modules
│       │   └── tests/            # Pytest suite against live PostgreSQL 16
│       ├── run_dev.py            # Zero-Docker local PostgreSQL 16 + Alembic + Uvicorn launcher
│       ├── Dockerfile
│       ├── requirements.txt
│       └── .env.example
└── docs/
    ├── ARCHITECTURE.md
    └── TEST_REPORT.md
```

---

## 2. Final Backend Architecture & API Modules

The backend uses a **modular monolith** built on Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, and PostgreSQL (`pg8000` pure-Python driver + conditional PostGIS support).

### API v1 Modules (`services/backend/app/api/v1/`)
- `auth.py`: `/auth/register`, `/auth/login`, `/auth/guest`, `/auth/refresh` (with family-based reuse detection), `/auth/logout`, `/auth/me`
- `users.py`: `/users/me` (GET/PATCH), `/users` (OPERATOR/ADMIN), `/users/{user_id}` (ADMIN RBAC)
- `reports.py`: `/reports` (POST/GET), `/reports/mine`, `/reports/{report_id}` (GET/PATCH), `/reports/{report_id}/media` (MIME + magic-byte signature validation)
- `media.py`: `/media/{media_id}` (restricted raw media access for owner or authority roles)
- `incidents.py`: `/incidents` (POST/GET), `/incidents/nearby` (`ST_DWithin` or Haversine fallback), `/incidents/{id}` (GET/PATCH), `/review`, `/merge`, `/split`, `/assign`, `/events`, `/close`, `/reopen`, `/priority/evaluate`
- `assignments.py`: `/teams`, `/assignments` (GET/POST with reassignment tracking)
- `jurisdictions.py`: `/departments`, `/jurisdictions/recommend` (returns explicit `"Jurisdiction recommendation requires verification."` advisory when unverified)
- `complaints.py`: `/complaints/prepare`, `/complaints`, `/complaints/{id}`, `/complaints/{id}/submit` (honestly marks `integration_status = "NOT_CONNECTED"` unless an assisted external reference ID is recorded)
- `notifications.py`: `/notifications`, `/notifications/{id}/read`, `/notifications/read-all`
- `wards.py`: `/wards` (filterable by BBMP zone)
- `analytics.py`: `/analytics/overview`, `/analytics/hotspots`, `/analytics/data-sources`, `/analytics/events`
- `audit.py`: `/audit` (OPERATOR/ADMIN)
- `websocket.py`: `/ws` (JWT-authenticated WebSocket endpoint)
- Health & Docs (`main.py`): `GET /health` (DB & PostGIS status without secret exposure), `/docs`, `/redoc`

---

## 3. Database Schema (21 Relational Tables)

All tables use UUID primary keys, UTC timestamps (`TIMESTAMPTZ`), foreign keys, and transactional mutations:

1. `users` — Accounts with `user_role_enum` (`CITIZEN`, `RESPONDER`, `OPERATOR`, `ADMIN`), Argon2 hashes, ward/department links.
2. `user_consents` — Explicit timestamped consent records.
3. `refresh_tokens` — SHA-256 hashed refresh tokens with `family_id` & rotation revocation tracking.
4. `wards` — Bengaluru wards with population, vulnerability, drainage bottleneck, SLA, and coordinates.
5. `departments` — BBMP SWD, BBMP Roads, BWSSB, BTP Traffic, BESCOM, SDRF with `official_mapping_verified` flag.
6. `teams` — Field response units, vehicles, crew size, equipment, and live dispatch status.
7. `citizen_reports` — Original citizen submissions with coordinate range check constraints and idempotency keys.
8. `media_assets` — Validated evidence metadata + storage abstraction key (`local` or `s3` boundary).
9. `incidents` — Official incident lifecycle records (`REPORTED`, `UNDER_REVIEW`, `VERIFIED`, `ASSIGNED`, `RESPONSE_IN_PROGRESS`, `RESOLVED`, `CLOSED`, `REJECTED`, `REOPENED`), storing exact coordinates internally and coarsened `public_latitude` / `public_longitude` for public views.
10. `incident_reports` — Junction preserving all original reports across merge/split operations.
11. `incident_evidence` — Evidence provenance linked to incidents and source reports.
12. `ai_assessments` — **Versioned** AI advisory records (`is_advisory_only = true`); never overwrites prior versions.
13. `risk_assessments` — Deterministic Flood Priority Index history with factor breakdown and unvalidated-weight disclaimer.
14. `assignments` — Team dispatch history and `reassigned_from_assignment_id` chain.
15. `response_events` — Chronological timeline with `is_public_to_citizen` visibility control.
16. `official_complaints` — Prepared civic work-order packets with separate `external_reference_id` and `integration_status = "NOT_CONNECTED"`.
17. `notifications` — Citizen & authority alerts separating forecast advisories from confirmed incidents.
18. `audit_logs` — Immutable operational audit trail.
19. `data_sources` — Explicit integration status disclosures (`SIMULATED_DEMO` vs `DISCONNECTED_NOT_INTEGRATED`).
20. `source_observations` — Simulated/historical telemetry observation records.
21. `historical_hotspots` — Chronic Bengaluru flooding corridors.

When PostgreSQL has PostGIS enabled (e.g., via `docker-compose.yml` `postgis/postgis:16-3.4`), `0001_initial_schema.py` adds generated `geom geography(Point, 4326)` columns and GIST spatial indexes on `wards`, `teams`, `citizen_reports`, `incidents`, and `historical_hotspots`.

---

## 4. Deterministic Priority Engine (`app/services/priority_engine.py`)

```text
FPI = 0.30 × Life Safety Severity
    + 0.25 × Potential Exposure
    + 0.20 × Flood Intensity
    + 0.15 × Critical Infrastructure Impact
    + 0.10 × Evidence Confidence
```

- All inputs normalized `0–100`; exposure is represented as range bounds (`exposure_range_min`–`exposure_range_max`).
- Low evidence confidence never suppresses a credible life-safety hazard.
- Emergency override promotes credible immediate-danger reports to `P1-Immediate` (`>= 86`).
- AI cannot automatically close an official incident; operators retain final authority.

---

## 5. Authentication, RBAC & Privacy

- **Password Hashing:** Argon2 (`argon2-cffi`).
- **Tokens:** Short-lived JWT access tokens + rotating refresh tokens (reuse revokes the entire token family).
- **Roles:** `CITIZEN`, `RESPONDER`, `OPERATOR`, `ADMIN` enforced via FastAPI dependencies (`require_roles`).
- **Admin Provisioning:** No hardcoded production admin exists; use `python -m app.cli seed-admin` with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` environment variables.
- **Privacy:** Private citizen phone numbers/emails and exact reporter coordinates are withheld from public/unauthenticated responses; raw uploaded media requires owner or authority authorization.

---

## 6. Real-Time WebSocket Synchronization

- Authenticated endpoint `WS /api/v1/ws?token=<JWT>` validates tokens before accepting connections.
- PostgreSQL remains the **single source of truth**; WebSockets deliver typed event envelopes (`event_id`, `type`, `timestamp`, `payload`) scoped to authorized roles (`authority_only` vs. targeted reporter IDs).
- Frontend `ApiFloodGuardService` deduplicates by `event_id`, refreshes affected views via REST, and recovers missed updates automatically on reconnect with exponential backoff.

---

## 7. Frontend Service Abstraction (`@floodguard/shared`)

- `ApiClient` (`packages/shared/src/services/apiClient.ts`): environment base URL, per-app JWT session storage, automatic refresh rotation on `401`, normalized `ApiError`, request timeouts, `AbortSignal`, and idempotent `GET`-only retries.
- `ApiFloodGuardService` & `MockFloodGuardService` unified under `createFloodGuardClient({ mode: 'api' | 'mock', baseUrl, storagePrefix })`:
  - `VITE_USE_MOCK=true` / `EXPO_PUBLIC_USE_MOCK=true` switches cleanly to offline deterministic mock mode.
  - Default Phase 2 mode (`false`) connects both Citizen App and Authority Dashboard to the live FastAPI + PostgreSQL + WebSocket backend.

---

## 8. Phase 3 AI & External Integration Boundaries

Deferred intentionally until Phase 3 approval:
- Real computer-vision depth/flood-extent inference workers (`services/backend/app/workers/`).
- Live KSNDMC rain gauge, IMD Doppler radar, BBMP Sahaaya API, and IoT water-level sensor connectors (`services/backend/app/integrations/`).
- Redis pub/sub fan-out for multi-worker WebSocket scaling (`REDIS_URL`).
