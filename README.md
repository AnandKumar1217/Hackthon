# FLOODGUARD — Urban Flood Intelligence & Response Platform (Bengaluru)

**FLOODGUARD** is a full-stack urban flood intelligence, citizen reporting, and emergency-operations coordination platform built for Bengaluru. It connects:

1. **Citizen App (`frontend/citizen-app`)** — Expo / React Native (Android, iOS, Web) app for live flood maps, live-camera waterlogging reporting with automatic GPS & timestamp telemetry, alternate flood-avoiding routes, road advisories, and live report tracking.
2. **Authority Dashboard (`frontend/authority-dashboard`)** — React + TypeScript + Vite web command center for verifying citizen evidence, reviewing AI assessments & Flood Priority Index (FPI) scores, assigning response teams, managing incidents, viewing analytics, and running conceptual Digital Twin simulations.
3. **Backend Platform (`backend/`)** — FastAPI + SQLAlchemy + Alembic + PostgreSQL/PostGIS (with embedded `pgserver` for zero-setup local dev) + WebSocket real-time synchronization + AI flood intelligence & routing services.

> **Important Operational Disclaimer:** FLOODGUARD is a decision-support and coordination platform, not a replacement for official emergency services (`112` / `1533`). Government integrations, external messaging webhooks, and simulated Digital Twin scenarios are gated or clearly labeled unless explicitly configured with authorized credentials.

---

## Table of Contents

- [1. Repository Structure](#1-repository-structure)
- [2. Prerequisites](#2-prerequisites)
- [3. Quick Start (Local Development)](#3-quick-start-local-development)
- [4. Environment Configuration](#4-environment-configuration)
- [5. Citizen App (`frontend/citizen-app`)](#5-citizen-app-frontendcitizen-app)
- [6. Authority Dashboard (`frontend/authority-dashboard`)](#6-authority-dashboard-frontendauthority-dashboard)
- [7. Backend API (`backend/`)](#7-backend-api-backend)
- [8. Shared Packages (`frontend/packages/`)](#8-shared-packages-frontendpackages)
- [9. Typecheck, Build & Test Commands](#9-typecheck-build--test-commands)
- [10. Deployment Guide](#10-deployment-guide)
- [11. Known Setup Notes for Contributors](#11-known-setup-notes-for-contributors)

---

## 1. Repository Structure

```text
Hackthon/
├── backend/                          # FastAPI backend, Alembic migrations & pgserver dev runner
│   ├── alembic/                      # Database migrations (0001_initial_schema .. 0010_nullable_depth_estimate)
│   ├── app/
│   │   ├── api/v1/                   # REST & WebSocket routers (auth, reports, incidents, routes, etc.)
│   │   ├── core/                     # Config, security, rate limiting, logging
│   │   ├── db/                       # SQLAlchemy models & session management
│   │   ├── government_gateway/       # Isolated government integration gateway & circuit breakers
│   │   ├── integrations/             # Weather, OSM, satellite & sensor adapters
│   │   └── services/                 # AI assessment, FPI, authenticity, routing, Digital Twin
│   ├── .env.example                  # Backend environment template
│   ├── requirements.txt              # Python dependencies
│   ├── requirements.lock             # Locked Python dependencies
│   ├── Dockerfile                    # Container build for backend
│   └── run_dev.py                    # Local dev runner (starts embedded PostgreSQL + Alembic + Uvicorn)
├── frontend/
│   ├── authority-dashboard/          # Vite + React + TypeScript Authority Command Center
│   │   ├── src/
│   │   │   ├── components/           # CommandOverviewView, BengaluruMap2D, IncidentDetailView, etc.
│   │   │   ├── hooks/                # useFloodGuardStore (WebSocket + 15s background sync)
│   │   │   ├── services/             # API client wiring
│   │   │   └── styles/dashboard.css  # Official light-theme tokens synced with Citizen App
│   │   └── .env.example
│   ├── citizen-app/                  # Expo SDK 58 + React Native + Web Citizen App
│   │   ├── assets/ui/                # Splash, onboarding, language & welcome illustrations
│   │   ├── assets/map-pins/          # Native Android map marker PNGs
│   │   ├── src/
│   │   │   ├── components/           # CitizenUI (BottomTabBar, SkyBackdrop), CitizenFloodMap, WebLiveCameraModal
│   │   │   ├── screens/              # PreAuth, Home, FloodMap, AlternateRoute, ReportFlooding, MyReports, Profile
│   │   │   └── utils/                # deviceLocation, liveCameraRuntime, routeNavigation, roadAdvisories, androidBack
│   │   ├── app.json / app.config.js  # Expo configuration & native permissions
│   │   ├── eas.json                  # EAS build profiles (development, preview, production)
│   │   └── .env.example
│   └── packages/
│       ├── design-system/            # Shared severity/status tokens & web CSS (`@floodguard/design-system`)
│       └── shared/                   # Shared TypeScript types, API client, mock store & Vitest suite (`@floodguard/shared`)
├── .github/workflows/ci-release.yml  # CI workflow
├── docker-compose.yml                # Multi-service Docker Compose setup
├── render.yaml                       # Render blueprint deployment config
├── fly.toml                          # Fly.io backend deployment config
└── package.json                      # Root scripts & overrides
```

---

## 2. Prerequisites

- **Node.js** `>= 20.x` and **npm** `>= 10.x`
- **Python** `3.11+` (tested with `3.12`) with `venv`
- **Expo Go** (for quick mobile testing) or **Android Studio / EAS CLI** (for native Development Builds with `expo-maps` & `expo-image-picker`)
- *(Optional)* **Docker & Docker Compose** for containerized PostgreSQL/PostGIS deployment

---

## 3. Quick Start (Local Development)

### Step 1: Clone & Install Node Dependencies

```bash
git clone <your-repo-url>
cd Hackthon
npm install
```

> If `frontend/` packages need local linking after moving into `frontend/`, run `npm install` inside `frontend/citizen-app`, `frontend/authority-dashboard`, or `frontend/packages/shared` as needed.

### Step 2: Set Up & Run the Backend (`:8000`)

**Windows PowerShell:**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe run_dev.py
```

**macOS / Linux:**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python run_dev.py
```

`run_dev.py` automatically:
1. Starts an embedded local PostgreSQL instance (`backend/pgdata/`) when using local dev.
2. Runs `alembic upgrade head`.
3. Starts Uvicorn on `http://0.0.0.0:8000` (health check: `http://127.0.0.1:8000/health`).

### Step 3: Run the Authority Dashboard Website (`:5173`)

```bash
cd frontend/authority-dashboard
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
npm run dev -- --host 0.0.0.0 --port 5173
```

Open **http://localhost:5173/** in your browser.

### Step 4: Run the Citizen App (`:8081`)

```bash
cd frontend/citizen-app
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
npx expo start --lan --port 8081
```

- Scan the displayed QR code with **Expo Go** on your phone (on the same Wi-Fi network), or press `w` to open the web version.
- **Physical Phone API URL:** In `frontend/citizen-app/.env`, set `EXPO_PUBLIC_API_URL=http://<YOUR_PC_LAN_IP>:8000` so your phone reaches your local backend instead of `localhost`.

---

## 4. Environment Configuration

### Backend (`backend/.env` from `backend/.env.example`)

| Variable | Description |
|---|---|
| `ENVIRONMENT` | `development` \| `testing` \| `demonstration` \| `production` |
| `DEBUG` | `true` for local dev, `false` in production |
| `SEED_DEMO_ON_BOOT` | Seeds demo users/incidents on startup (`false` in production) |
| `DATABASE_URL` | PostgreSQL SQLAlchemy URL (`postgresql+pg8000://...`) |
| `REDIS_URL` | Optional Redis URL (falls back to in-memory locally if empty) |
| `JWT_SECRET_KEY` | Random secret (`>= 32` chars; must be rotated in production) |
| `CORS_ORIGINS` | Comma-separated allowed origins (no wildcards in production) |
| `STORAGE_BACKEND` | `local` (writes to `LOCAL_STORAGE_DIR=./storage`) or `s3` |
| `MAX_UPLOAD_BYTES` | Max upload bytes (`5242880` = 5 MB default) |
| `OPENWEATHER_API_KEY` | OpenWeatherMap key used by `/api/v1/weather/local` |
| `OPENROUTESERVICE_API_KEY` | OpenRouteService key used for flood-avoiding `driving-car` routes |
| `IMD_API_KEY`, `KSNDMC_API_TOKEN`, `SAHAAYA_API_KEY` | Optional authorized external agency credentials |

### Authority Dashboard (`frontend/authority-dashboard/.env`)

| Variable | Description |
|---|---|
| `VITE_API_URL` | Backend base URL (e.g. `http://localhost:8000`) |
| `VITE_USE_MOCK` | `false` to use live backend API, `true` for offline demo mode |

### Citizen App (`frontend/citizen-app/.env`)

| Variable | Description |
|---|---|
| `EXPO_PUBLIC_API_URL` | Backend URL (`http://localhost:8000` on web, `http://<LAN_IP>:8000` on phone) |
| `EXPO_PUBLIC_USE_MOCK` | `false` for live backend API |
| `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` | Google Maps SDK key for native Android `expo-maps` Development Builds |

---

## 5. Citizen App (`frontend/citizen-app`)

### Key Screens & Capabilities
- **Splash & Onboarding (`PreAuthScreens.tsx`)**
  - Animated `FloodGuardLogo` / `shield_logo.png` splash, 4-language selector (`English`, `ಕನ್ನಡ`, `తెలుగు`, `हिन्दी`), and 3-slide onboarding using `assets/ui/` artwork.
  - Welcome, Log In (with password visibility toggle & demo credentials fill), Sign Up, Guest access, and **Allow Device Location** (`requestRealDeviceLocation` with OS permission prompt + settings fallback).
- **Home (`HomeScreen.tsx`)**
  - Real-device GPS sync on launch & foreground resume (`AppState === 'active'`), compact local weather banner, interactive map preview (excluding `closed` / `resolved` / `rejected` incidents), quick tools (**Alternate Route**, **Road Advisories**), consolidated road advisories with user-uploaded photos, and clickable `112` emergency dialer.
- **Flood Map (`FloodMapScreen.tsx`, `CitizenFloodMap.*.tsx`)**
  - Full-screen interactive map (`expo-maps` on native Dev Build, `maplibre-gl` on Web), category/severity map symbols (`Flood`, `Accident`, `Hazard`, `You`), `Me` / `Incidents` / `+` / `-` controls, search & filters, **Incident List**, and single-card incident preview.
- **Alternate Route (`AlternateRouteScreen.tsx`)**
  - Empty destination search with 3-character autocomplete, tap-to-pin destination on the map, flood-avoiding route calculation via backend `/api/v1/routes/alternate` (OpenRouteService `avoid_polygons`), and Google Maps handoff.
- **Live Camera Report (`ReportFloodingScreen.tsx`, `liveCameraRuntime.ts`, `WebLiveCameraModal.*.tsx`)**
  - **Live Camera Only** photo capture (native rear camera via `expo-image-picker` or Web `getUserMedia` viewfinder), automatic GPS coordinates + live ticking date/time stamp, water-level selector (`Ankle / Low`, `Knee / Watch`, `Waist / Danger`), issue tags, clickable `112` badge, offline queue persistence, and **Send to Authority for Verification**.
- **My Reports (`ReportTrackingScreens.tsx`)**
  - Clean `"Sent!"` confirmation screen and animated 4-step live tracker (`Reported → Verified → Assigned → Resolved`), synced automatically every 15s and via WebSocket.
- **Profile (`AlertsAndProfileScreens.tsx`)**
  - Single-screen Profile with inline name edit, Refresh GPS, inline language pills, alert/GPS switches, My Reports link, clickable `112` helpline, inline data-erasure confirmation, and Sign Out.
- **Navigation (`App.tsx`, `CitizenUI.tsx`, `androidBack.ts`)**
  - Single-row floating glass `BottomTabBar` with **Report** down in the dock and animated active pill.
  - Android hardware Back closes nested views first, falls back from non-Home tabs to Home (`Home → Map → Profile → Back = Home`), and double-presses on Home to exit.

> **Native Camera / Native Maps Note:** Inside Expo Go, native modules not bundled in Expo Go (such as custom native map/camera configurations) may fall back or prompt for a Development Build. Build a native Android Dev Client with `npx expo run:android` or `eas build --profile development --platform android` to include `expo-maps` and `expo-image-picker` natively.

---

## 6. Authority Dashboard (`frontend/authority-dashboard`)

- **Light-Theme Operations UI:** Aligned with the Citizen App palette (`#0066E8` primary blue, `#059669` resolved emerald, `#F4F8FD` light canvas, `#0F172A` headings).
- **6 Primary Sections:**
  1. **Overview (`CommandOverviewView.tsx`)** — Operations summary header, 4 KPI cards (**Critical & High**, **Pending Verification**, **Active Deployments**, **Resolved**), active incident map preview, **Priority Queue** (excluding `resolved` / `closed` / `rejected`), **Operations Log**, and **Field Readiness**.
  2. **Incidents (`PriorityQueueView.tsx`, `IncidentDetailView.tsx`)** — Search/filters, evidence inspection with HMAC-signed media URLs, AI assessment & FPI breakdown, duplicate merge/split, and officer actions (**Verify**, **Reject**, **Assign Team**, **Update Status**, **Close/Reopen**).
  3. **Live Map (`BengaluruMap2D.tsx`)** — Leaflet + MapLibre GL vector/raster map showing active incidents (excluding `resolved`/`closed`/`rejected`), ward boundaries, road cautions, historical hotspots, and response crews.
  4. **Response Teams (`CommandHubViews.tsx`, `DispatchAndCivicViews.tsx`)** — Department rosters, assignments, response timeline, and complaint gateway.
  5. **Analytics (`AnalyticsAndHotspotsViews.tsx`)** — Ward-level counts, historical hotspots, and incident trends.
  6. **Settings & Governance (`GovernanceAndSettingsViews.tsx`, `InteroperabilityView.tsx`)** — Officer profile, RBAC user management, data sources, audit logs, and interoperability views.
- **Live Sync (`useFloodGuardStore.ts`)**: Combines WebSocket real-time events with a 15-second background refresh and window-focus / visibility sync.

---

## 7. Backend API (`backend/`)

FastAPI routers mounted under `/api/v1/` (`backend/app/api/v1/`):

- `auth.py` — Login, register, guest session, refresh token rotation, logout
- `users.py` — Citizen & authority profiles, RBAC user management, consent & data erasure
- `reports.py` — Citizen report submission (including `capture_source='live_camera'`), offline sync, evidence upload
- `incidents.py` — Incident listing, verification, rejection, merge/split, status transitions, timeline
- `assignments.py` — Response teams, jurisdictions, incident assignment & acknowledgement
- `media.py` — Protected evidence upload & HMAC-signed media URLs
- `routes.py` — Flood-avoiding alternate route calculation (OpenRouteService `avoid_polygons`)
- `intelligence.py` & `sprint_intelligence.py` — AI visual flood assessment, FPI scoring, authenticity heuristics, corroboration
- `analytics.py`, `wards.py`, `simulations.py`, `notifications.py`, `eoc.py`, `complaints.py`, `government_gateway.py`, `integrations.py`, `interoperability.py`, `governance.py`, `audit.py`, `reliability.py`, `security_ops.py`, `field_pilot.py`, `websocket.py`

Interactive API docs when running locally:
- Swagger UI: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/health`

---

## 8. Shared Packages (`frontend/packages/`)

- **`@floodguard/design-system`** (`frontend/packages/design-system`): Color/severity/status tokens (`getSeverityMeta`, `getStatusMeta`) and `web.css`.
- **`@floodguard/shared`** (`frontend/packages/shared`): Shared TypeScript domain models, `FloodGuardClient` API + mock adapter, `citizenNavigationPolicy`, and Vitest unit tests.

---

## 9. Typecheck, Build & Test Commands

Run inside each workspace directory:

```bash
# Authority Dashboard — TypeScript check & production build
cd frontend/authority-dashboard
npm run typecheck
npm run build        # Outputs to frontend/authority-dashboard/dist

# Citizen App — TypeScript check & web production export
cd frontend/citizen-app
npm run typecheck
npm run build:web    # Outputs to frontend/citizen-app/dist

# Shared Package — Vitest unit tests
cd frontend/packages/shared
npm test
```

> **Note on Root `package.json`:** The repository root `package.json` currently still lists `"workspaces": ["apps/*", "packages/*"]` from before the directory reorganization into `frontend/`. Update `workspaces` in `package.json` to `["frontend/*", "frontend/packages/*"]` if you want root `npm run typecheck` / `npm test` shortcuts to resolve from the root.

---

## 10. Deployment Guide

### Option A: Docker Compose (`docker-compose.yml`)
1. Copy and configure production environment variables in `backend/.env` (`ENVIRONMENT=production`, `DEBUG=false`, `SEED_DEMO_ON_BOOT=false`, strong `JWT_SECRET_KEY`, `DATABASE_URL`, `CORS_ORIGINS`).
2. Run:
   ```bash
   docker compose up --build -d
   ```

### Option B: Render (`render.yaml`) or Fly.io (`fly.toml`)
- **Backend:** Deploy `backend/` using `backend/Dockerfile` (`alembic upgrade head` + `uvicorn app.main:app --host 0.0.0.0 --port $PORT`). Configurations are provided in `render.yaml` and `fly.toml`.
- **Authority Dashboard:** Build `frontend/authority-dashboard` (`npm run build`) with `VITE_API_URL=https://<your-api-domain>` and `VITE_USE_MOCK=false`, then host `dist/` on any static host / CDN (Vercel, Cloudflare Pages, Render Static Site, Nginx).
- **Citizen App Mobile Builds (EAS):** Configure `frontend/citizen-app/eas.json` and `.env.production.example`, then run:
  ```bash
  cd frontend/citizen-app
  eas build --profile development --platform android   # Dev Client APK (expo-maps + expo-image-picker)
  eas build --profile production --platform android    # Production AAB/APK
  ```
- **Citizen App Web Build:** Run `npm run build:web` in `frontend/citizen-app` and serve `dist/`.

---

## 11. Known Setup Notes for Contributors

1. **Test Import Paths After `frontend/` Move:** Two Vitest files in `frontend/packages/shared/tests/` (`mapFocus.test.ts` and `routeNavigation.test.ts`) still reference `../../../apps/citizen-app/...` instead of `../../../citizen-app/...`. Update those two import paths (and root `package.json` `workspaces`) before running CI from root.
2. **Stray `apps/` Directory:** A single leftover `apps/authority-dashboard/src/App.tsx` file exists from before the move to `frontend/`; the active Authority Dashboard lives in `frontend/authority-dashboard/`.
3. **Stale Embedded Postgres PID on Windows:** If local `backend/run_dev.py` was force-killed previously and fails to start Postgres with a lock/log sharing error, stop any lingering `postgres` process and remove `backend/pgdata/postmaster.pid` before restarting `run_dev.py`.
