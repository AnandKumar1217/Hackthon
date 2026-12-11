# FLOODGUARD — Urban Flood Intelligence & Response Orchestration Platform

> **Tagline:** Predict. Understand. Prioritize. Respond. Prevent.  
> **Initial Focus:** Bengaluru, India  
> **Current Milestone:** Phase 9 Release Engineering Prepared (Local Production Bundles Built & Tested with Zero `localhost` Leaks; Cloud Deployment Pending Provider Credentials & Approval)

---

## Prerequisites

- **Node.js** `20+` (verified on `v24.20.0`, `npm 11.19.0`)
- **Python** `3.12+` (verified on `3.12.10`)
- **Optional:** Docker & Docker Compose (for `postgis/postgis:16-3.4` + `redis:7-alpine`). When Docker is absent on Windows/macOS/Linux, `services/backend/run_dev.py` boots an embedded PostgreSQL 16 instance automatically.

---

## Installation & Environment Setup

### 1. Frontend & Shared Packages
```powershell
npm.cmd install
```

### 2. Backend Environment
Create `services/backend/.env` from `.env.example` (never commit `.env`):
```powershell
Copy-Item services\backend\.env.example services\backend\.env
```

Create Python virtual environment & install dependencies:
```powershell
python -m venv services\backend\.venv
services\backend\.venv\Scripts\python.exe -m pip install -r services\backend\requirements.txt
```

### 3. Frontend API URL Configuration
- **Authority Dashboard (`apps/authority-dashboard/.env`):**
  ```env
  VITE_API_URL=http://localhost:8000
  VITE_USE_MOCK=false
  ```
- **Citizen Mobile App (`apps/citizen-app/.env`):**
  - Browser testing on the same machine:
    ```env
    EXPO_PUBLIC_API_URL=http://localhost:8000
    EXPO_PUBLIC_USE_MOCK=false
    ```
  - Physical Android/iOS device via Expo Go on the same Wi-Fi/LAN (replace `<YOUR_LAN_IP>` with e.g. `192.168.1.50`):
    ```env
    EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:8000
    EXPO_PUBLIC_USE_MOCK=false
    ```

---

## Database Setup & Migrations

### Option A: Docker Compose (PostgreSQL + PostGIS + Redis + Backend)
```powershell
docker compose up -d
```

### Option B: External PostgreSQL / PostGIS Manual Setup
```powershell
Set-Location services\backend
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.cli seed-demo
```

### Provisioning an Admin User (Development)
Supply credentials via environment variables (no hardcoded production admin):
```powershell
$env:SEED_ADMIN_EMAIL="admin@floodguard.local"
$env:SEED_ADMIN_PASSWORD="StrongDevPassword#2026"
services\backend\.venv\Scripts\python.exe -m app.cli seed-admin
```

---

## Exact Commands to Run All Applications (Windows PowerShell)

### 1. Start Backend (PostgreSQL 16 + Alembic + Seed + FastAPI on `:8000`)
```powershell
Set-Location c:\Users\tammi\Downloads\Projects\Hackthon\services\backend
.\.venv\Scripts\python.exe run_dev.py
```
- Health check: `http://localhost:8000/health`
- Swagger OpenAPI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`

### 2. Start Authority Command Dashboard (`http://localhost:5173`)
```powershell
npm.cmd --workspace=@floodguard/authority-dashboard run dev
```

### 3. Start Citizen Mobile App (`http://localhost:8082`)
```powershell
npm.cmd --workspace=@floodguard/citizen-app run web
```
*(Or `npm.cmd --workspace=@floodguard/citizen-app start` for Expo Go QR code on physical Android/iOS devices.)*

---

## Running Automated Tests & Builds

```powershell
# 1. Backend Pytest Suite (Auth, RBAC, Reports, Incidents, Priority Engine, DB/Migrations, WebSockets)
Set-Location c:\Users\tammi\Downloads\Projects\Hackthon\services\backend
.\.venv\Scripts\python.exe -m pytest -v

# 2. Shared Mock Service Tests
Set-Location c:\Users\tammi\Downloads\Projects\Hackthon
npm.cmd --workspace=@floodguard/shared test

# 3. Authority Dashboard Typecheck + Production Build
npm.cmd --workspace=@floodguard/authority-dashboard run build

# 4. Citizen App TypeScript Check
npm.cmd --workspace=@floodguard/citizen-app run typecheck
```

---

## Full-Stack Demonstration Workflow

1. Open **Authority Dashboard** (`http://localhost:5173`) and sign in with seeded demo operator `ananya.deshmukh@floodguard.demo` / `DemoPass#2026`.
2. Open **Citizen Mobile App** (`http://localhost:8082`), advance through Splash/Onboarding, and sign in as `aarav.sharma@citizen.demo` / `DemoPass#2026` (or **Continue as Guest**).
3. Submit a flood report from the **Report** tab. It persists to PostgreSQL (`POST /api/v1/reports`) and notifies the Authority Dashboard in real time over WebSockets.
4. In **Authority Dashboard -> Incident Priority Queue -> Review**, verify the incident, assign a response team, and add a public response note.
5. Watch the **Citizen App -> My Reports -> Report Details** view display **AI Processing Status (Advisory Only)** while the timeline updates live with **Authority Acknowledgement**, assigned team, and response note.

---

## Phase 3 AI Intelligence Engine & Evaluation

- **Modular Intelligence Engine:** Located in `services/backend/app/intelligence/` with asynchronous background execution via FastAPI `BackgroundTasks` so citizen report submission never blocks or fails if AI inference errors.
- **Image Analysis & Honesty Guardrails:** Runs OpenCV quality gating (`quality.py`), flood scene classification (`MobileNetV3-FloodScene-Adapter`), urban object detection (`YOLO11n-UrbanScene-Adapter`), and visible water-region estimation (`SegFormer-B0-WaterRegion-Adapter`). Never fabricates physical water depth in cm, flow velocity, flood volume, or road safety certification.
- **Synthetic Benchmark Script (Controlled Fixtures Only):**
```powershell
Set-Location c:\Users\tammi\Downloads\Projects\Hackthon\services\backend
.\.venv\Scripts\python.exe -m app.intelligence.models.evaluate_synthetic
```
- **Model Registry & Health:** Inspect registered models, licences, average latency, and pipeline monitoring at `GET /api/v1/intelligence/models` and `GET /api/v1/intelligence/health`, or under **Model Performance** in the Authority Dashboard.

---

## Phase 4 Real-World Integrations & Geospatial Setup

- **Environment Configuration:** Copy `services/backend/.env.example` to `services/backend/.env`. Permitted open APIs (`Open-Meteo` CC BY 4.0 weather/forecast, `Copernicus GLO-90 DEM` elevation, `Copernicus CDSE` public OData catalog, bounded `OSM Overpass`) work out of the box when `ENABLE_EXTERNAL_LIVE_SYNC=true`.
- **Optional Institutional / Restricted Keys:** Supply `IMD_API_KEY` + `IMD_JWT_TOKEN`, `KSNDMC_API_URL` + `KSNDMC_API_TOKEN`, `CDSE_CLIENT_ID` + `CDSE_CLIENT_SECRET`, or `SAHAAYA_API_URL` + `SAHAAYA_API_KEY` only with official authorization. Unconfigured institutional adapters stay `NOT_CONNECTED`.
- **Optional Local GIS GeoJSON Bundles:** Place authorized GeoJSON extracts in `services/backend/data/geospatial/` (`bbmp_wards.geojson`, `osm_roads.geojson`, `critical_facilities.geojson`) to enable polygon ward containment and offline road/facility overlays without hitting public Overpass caps.
- **Manual Refresh & APIs:** Operators/Admins can trigger live syncs via **Authority Dashboard -> Data-Source Monitoring -> Sync Now** or `POST /api/v1/data-sources/{source_id}/sync`. Inspect current vs forecast weather separately at `GET /api/v1/weather/current` and `GET /api/v1/weather/forecast`.

---

## Phase 5 3D Digital Twin & Scenario Simulation

- **Digital Twin UI:** Open **Authority Dashboard -> 3D Digital Twin** (synchronized with **Live Incident Map**). Toggle terrain/roads/buildings/facilities/scenario water/rain/flow arrows, adjust vertical exaggeration & water opacity, scrub timeline playback, create custom rainfall scenarios (`mm/hr` + duration `minutes`), and run side-by-side **What-If Comparisons**.
- **Model Validation Boundary:** All scenarios run on `DemonstrationScenarioEngine` (`NON_VALIDATED_DEMONSTRATION`). Municipal SWD `.inp` networks required for **EPA SWMM 5.x** are not connected publicly, so simulation layers represent illustrative conceptual runoff pressure rather than certified physical inundation depth or safe transit advisories.
- **2D Fallback:** If hardware/browser WebGL is unavailable, the viewport displays a fallback button back to the interactive 2D SVG GIS Map.

---

## Phase 6 Production Readiness, Security & Deployment Documentation

- **Security Architecture & Policy:** [docs/SECURITY.md](docs/SECURITY.md) — Argon2id hashing, JWT refresh rotation, RBAC, EXIF removal, HMAC signed media URLs, `DELETE /api/v1/users/me/data` anonymization, security headers, and explicit non-certification disclosures.
- **Deployment Guide:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Multi-stage non-root Docker builds (`services/backend/Dockerfile`, `apps/authority-dashboard/Dockerfile` + `nginx.conf`), `docker-compose.yml`, `render.yaml`, `fly.toml`, and Expo EAS (`apps/citizen-app/eas.json`).
- **Operations & Backup Runbook:** [docs/OPERATIONS.md](docs/OPERATIONS.md) — `/health/live`, `/health/ready`, `/api/v1/analytics/system-health`, `X-Request-ID` tracing, verified `pg_dump` / `psql` backup & restore, and resilience recovery.
- **Host Tooling Disclosure:** `docker` and `eas` CLIs are not installed on this Windows host, so Docker Compose image builds and Android APK/AAB binaries are packaged and ready to run in CI/cloud runners rather than built locally, and no external public URL is claimed live until deployed with target credentials.

### Phase 6 Verification Commands
```powershell
# 1. PostgreSQL Backup & Restore Parity Verification
Set-Location c:\Users\tammi\Downloads\Projects\Hackthon\services\backend
.\.venv\Scripts\python.exe -m app.tests.verify_backup_restore

# 2. Concurrent Load & Observability Benchmark (requires running :8000 backend)
.\.venv\Scripts\python.exe -m app.tests.benchmark_phase6_load
```

---

## Phase 7 Hackathon Showcase & Presentation Kit (`docs/hackathon-showcase/`)

- **Executive Pitch & Story:** [PRODUCT_STORY.md](docs/hackathon-showcase/PRODUCT_STORY.md), [PROBLEM_VALIDATION.md](docs/hackathon-showcase/PROBLEM_VALIDATION.md), [COMPETITIVE_ANALYSIS.md](docs/hackathon-showcase/COMPETITIVE_ANALYSIS.md)
- **Live Demo & Runbook:** [DEMO_SCRIPT.md](docs/hackathon-showcase/DEMO_SCRIPT.md) (5–7 min timestamped storyboard), [DEMO_RUNBOOK.md](docs/hackathon-showcase/DEMO_RUNBOOK.md) (accounts, reset steps, live failovers), [SCREENSHOT_CHECKLIST.md](docs/hackathon-showcase/SCREENSHOT_CHECKLIST.md) (`16` genuine UI captures)
- **Presentation & Technical Depth:** [PITCH_DECK_CONTENT.md](docs/hackathon-showcase/PITCH_DECK_CONTENT.md) (12 slides + speaker notes), interactive browser slide deck [PITCH_DECK.html](docs/hackathon-showcase/PITCH_DECK.html), [TECHNICAL_ARCHITECTURE_PRESENTATION.md](docs/hackathon-showcase/TECHNICAL_ARCHITECTURE_PRESENTATION.md), [AI_EXPLANATION.md](docs/hackathon-showcase/AI_EXPLANATION.md), [TECHNICAL_DEEP_DIVE.md](docs/hackathon-showcase/TECHNICAL_DEEP_DIVE.md)
- **Judge Readiness & Audit Inventory:** [JUDGE_QA.md](docs/hackathon-showcase/JUDGE_QA.md) (`36` Q&As), [IMPLEMENTATION_TRUTH_MATRIX.md](docs/hackathon-showcase/IMPLEMENTATION_TRUTH_MATRIX.md) (strict 5-tier verification audit)

---

## Phase 8 Independent Audit, Fixes & Final Verification (`docs/final-audit/`)

- **Audit & Findings:** [INDEPENDENT_AUDIT.md](docs/final-audit/INDEPENDENT_AUDIT.md) (`31` findings: `3` Critical, `15` High, `9` Medium, `4` Low) & [BUG_FIX_REPORT.md](docs/final-audit/BUG_FIX_REPORT.md)
- **UX, Security, Performance & Accessibility:** [UX_REFINEMENT_REPORT.md](docs/final-audit/UX_REFINEMENT_REPORT.md), [SECURITY_AUDIT.md](docs/final-audit/SECURITY_AUDIT.md), [PERFORMANCE_REPORT.md](docs/final-audit/PERFORMANCE_REPORT.md), [ACCESSIBILITY_REPORT.md](docs/final-audit/ACCESSIBILITY_REPORT.md), [AI_TRUSTWORTHINESS_REPORT.md](docs/final-audit/AI_TRUSTWORTHINESS_REPORT.md)
- **Test Matrix, Limitations & Sign-Off:** [FINAL_TEST_MATRIX.md](docs/final-audit/FINAL_TEST_MATRIX.md), [FINAL_KNOWN_LIMITATIONS.md](docs/final-audit/FINAL_KNOWN_LIMITATIONS.md), [HACKATHON_READINESS_REPORT.md](docs/final-audit/HACKATHON_READINESS_REPORT.md), and [TEST_REPORT.md](docs/TEST_REPORT.md) (`28/28` pytest, `6/6` Vitest, `0` TypeScript errors, `0` build errors, `21/21` Chrome E2E checks across Phase 5/6/8)

---

## Phase 9 Release Engineering, Multi-Environment Setup & Verification (`docs/release/`)

- **Deployment & Architecture:** [DEPLOYMENT_READINESS.md](docs/release/DEPLOYMENT_READINESS.md), [DEPLOYMENT_ARCHITECTURE.md](docs/release/DEPLOYMENT_ARCHITECTURE.md), [ENVIRONMENT_VARIABLES.md](docs/release/ENVIRONMENT_VARIABLES.md)
- **Service & App Release Specs:** [BACKEND_DEPLOYMENT.md](docs/release/BACKEND_DEPLOYMENT.md) (`requirements.lock` pinned), [DATABASE_DEPLOYMENT.md](docs/release/DATABASE_DEPLOYMENT.md), [AUTHORITY_DASHBOARD_RELEASE.md](docs/release/AUTHORITY_DASHBOARD_RELEASE.md), [CITIZEN_APP_RELEASE.md](docs/release/CITIZEN_APP_RELEASE.md)
- **CI/CD, Recovery & Verification:** [CI_CD.md](docs/release/CI_CD.md) (`.github/workflows/ci-release.yml`), [MONITORING_AND_RECOVERY.md](docs/release/MONITORING_AND_RECOVERY.md), [RELEASE_NOTES.md](docs/release/RELEASE_NOTES.md) (`v1.0.0-hackathon-rc1`), [PUBLIC_DEMO_VERIFICATION.md](docs/release/PUBLIC_DEMO_VERIFICATION.md)
- **Deployment Status Disclosure:** Static production bundles for both **Authority Dashboard** and **Citizen Web** (`npm run build:authority`, `npm run build:citizen-web`) built cleanly with **`0` `localhost:8000` leaks** and `31/31` backend tests pass; live public cloud URLs and EAS Android APK builds await connected hosting provider/Expo accounts and user approval.

---

## Phase 10 & Phase 11 FLOODGUARD 2.0 Research, Implementation & Validation (`docs/innovation/`)

- **Phase 10 Research & Roadmap (`11` Docs):** [FLOODGUARD_2_BASELINE.md](docs/innovation/FLOODGUARD_2_BASELINE.md), [ADVANCED_FLOOD_INTELLIGENCE.md](docs/innovation/ADVANCED_FLOOD_INTELLIGENCE.md), [AI_RESEARCH_AND_MODEL_SELECTION.md](docs/innovation/AI_RESEARCH_AND_MODEL_SELECTION.md), [DATASET_AND_VALIDATION_STRATEGY.md](docs/innovation/DATASET_AND_VALIDATION_STRATEGY.md), [ADVANCED_GEOSPATIAL_INTELLIGENCE.md](docs/innovation/ADVANCED_GEOSPATIAL_INTELLIGENCE.md), [DIGITAL_TWIN_2_ROADMAP.md](docs/innovation/DIGITAL_TWIN_2_ROADMAP.md), [PRIORITY_ENGINE_RESEARCH.md](docs/innovation/PRIORITY_ENGINE_RESEARCH.md), [FUTURE_PRODUCT_EXPANSION.md](docs/innovation/FUTURE_PRODUCT_EXPANSION.md), [INNOVATION_PRIORITY_MATRIX.md](docs/innovation/INNOVATION_PRIORITY_MATRIX.md), [PROTOTYPE_EXPERIMENTS.md](docs/innovation/PROTOTYPE_EXPERIMENTS.md), [RESEARCH_REFERENCES.md](docs/innovation/RESEARCH_REFERENCES.md).
- **Phase 11 Implemented Innovations & Scientific Reports (`docs/innovation/phase-11/`):** [PHASE_11_IMPLEMENTATION_PLAN.md](docs/innovation/PHASE_11_IMPLEMENTATION_PLAN.md), [IMPLEMENTATION_REPORT.md](docs/innovation/phase-11/IMPLEMENTATION_REPORT.md), [AI_MODEL_EVALUATION.md](docs/innovation/phase-11/AI_MODEL_EVALUATION.md), [GEOSPATIAL_VALIDATION.md](docs/innovation/phase-11/GEOSPATIAL_VALIDATION.md), [PRIORITY_ENGINE_VALIDATION.md](docs/innovation/phase-11/PRIORITY_ENGINE_VALIDATION.md), [DIGITAL_TWIN_VALIDATION.md](docs/innovation/phase-11/DIGITAL_TWIN_VALIDATION.md), [HISTORICAL_INTELLIGENCE.md](docs/innovation/phase-11/HISTORICAL_INTELLIGENCE.md), [MULTILINGUAL_INTELLIGENCE.md](docs/innovation/phase-11/MULTILINGUAL_INTELLIGENCE.md), [MODEL_GOVERNANCE.md](docs/innovation/phase-11/MODEL_GOVERNANCE.md), [API_INTEGRATION_REPORT.md](docs/innovation/phase-11/API_INTEGRATION_REPORT.md), [TEST_RESULTS.md](docs/innovation/phase-11/TEST_RESULTS.md) (`35/35` Pytest, `6/6` Vitest, `25/25` Chrome E2E steps across Phase 5/8/11 with `0` console errors), [KNOWN_LIMITATIONS.md](docs/innovation/phase-11/KNOWN_LIMITATIONS.md).

---

## Phase 12 Real-World Pilot, Stakeholder Research & Institutional Readiness (`docs/pilot/`)

- **Pilot Assessment & Design:** [PILOT_READINESS_ASSESSMENT.md](docs/pilot/PILOT_READINESS_ASSESSMENT.md), [BENGALURU_PILOT_PROPOSAL.md](docs/pilot/BENGALURU_PILOT_PROPOSAL.md), [STAKEHOLDER_MAPPING.md](docs/pilot/STAKEHOLDER_MAPPING.md), [OFFICIAL_INTEGRATION_READINESS.md](docs/pilot/OFFICIAL_INTEGRATION_READINESS.md)
- **Unexecuted Discovery Interview Instruments:** [CITIZEN_INTERVIEW_GUIDE.md](docs/pilot/CITIZEN_INTERVIEW_GUIDE.md), [AUTHORITY_INTERVIEW_GUIDE.md](docs/pilot/AUTHORITY_INTERVIEW_GUIDE.md), [TECHNICAL_INTERVIEW_GUIDE.md](docs/pilot/TECHNICAL_INTERVIEW_GUIDE.md)
- **Pilot Execution, Metrics & Operations:** [PILOT_WORKFLOW.md](docs/pilot/PILOT_WORKFLOW.md), [METRICS_AND_EVALUATION.md](docs/pilot/METRICS_AND_EVALUATION.md), [PRIVACY_AND_GOVERNANCE.md](docs/pilot/PRIVACY_AND_GOVERNANCE.md), [OPERATIONAL_MODEL.md](docs/pilot/OPERATIONAL_MODEL.md), [PILOT_RUNBOOK.md](docs/pilot/PILOT_RUNBOOK.md), [PILOT_SUCCESS_AND_STOP_CRITERIA.md](docs/pilot/PILOT_SUCCESS_AND_STOP_CRITERIA.md), [PILOT_FINAL_REPORT_TEMPLATE.md](docs/pilot/PILOT_FINAL_REPORT_TEMPLATE.md)
- **Institutional Status Disclosure:** Controlled Stage 1 sandbox dry-run preparation only; zero external officials contacted, zero citizen interviews executed, zero live municipal APIs connected, and zero formal DPDP legal compliance claimed without legal review.

---

## Phase 13 Developer Platform, Open-Source Strategy & API Ecosystem (`docs/ecosystem/`)

- **Readiness, Architecture & Quickstart:** [OPEN_SOURCE_READINESS.md](docs/ecosystem/OPEN_SOURCE_READINESS.md), [REPOSITORY_GUIDE.md](docs/ecosystem/REPOSITORY_GUIDE.md), [DEVELOPER_QUICKSTART.md](docs/ecosystem/DEVELOPER_QUICKSTART.md)
- **Public API, Standards, SDK & Events:** [API_ACCESS_POLICY.md](docs/ecosystem/API_ACCESS_POLICY.md), [PUBLIC_API_DESIGN.md](docs/ecosystem/PUBLIC_API_DESIGN.md), [INTEROPERABILITY.md](docs/ecosystem/INTEROPERABILITY.md), [SDK_STRATEGY.md](docs/ecosystem/SDK_STRATEGY.md), [WEBHOOK_EVENT_CATALOG.md](docs/ecosystem/WEBHOOK_EVENT_CATALOG.md)
- **Research, Governance & Adoption:** [RESEARCH_COLLABORATION.md](docs/ecosystem/RESEARCH_COLLABORATION.md), [CONTRIBUTING.md](docs/ecosystem/CONTRIBUTING.md) ([Root Contributing](CONTRIBUTING.md)), [CODE_OF_CONDUCT.md](docs/ecosystem/CODE_OF_CONDUCT.md) ([Root Conduct](CODE_OF_CONDUCT.md)), [SECURITY_REPORTING.md](docs/ecosystem/SECURITY_REPORTING.md), [RELEASE_POLICY.md](docs/ecosystem/RELEASE_POLICY.md), [CHANGELOG.md](CHANGELOG.md), [COMMUNITY_ADOPTION_STRATEGY.md](docs/ecosystem/COMMUNITY_ADOPTION_STRATEGY.md), [ECOSYSTEM_ROADMAP.md](docs/ecosystem/ECOSYSTEM_ROADMAP.md)
- **Open-Source Status Disclosure:** Repository remains `"private": true` pending explicit owner approval on root OSI `LICENSE`, full git-history secret scan, and maintainer onboarding.

---

## Phase 14 Enterprise Architecture, Multi-City Scalability & Reliability (`docs/scale/`)

- **Architecture, Multi-City & Multi-Tenant Design:** [CURRENT_ARCHITECTURE_ASSESSMENT.md](docs/scale/CURRENT_ARCHITECTURE_ASSESSMENT.md), [MULTI_CITY_ARCHITECTURE.md](docs/scale/MULTI_CITY_ARCHITECTURE.md), [MULTI_TENANT_DESIGN.md](docs/scale/MULTI_TENANT_DESIGN.md)
- **Scaling, Geospatial, Real-Time & AI Engines:** [GEOSPATIAL_SCALABILITY.md](docs/scale/GEOSPATIAL_SCALABILITY.md), [HIGH_VOLUME_PROCESSING.md](docs/scale/HIGH_VOLUME_PROCESSING.md), [REALTIME_EVENT_ARCHITECTURE.md](docs/scale/REALTIME_EVENT_ARCHITECTURE.md), [AI_INFERENCE_SCALABILITY.md](docs/scale/AI_INFERENCE_SCALABILITY.md)
- **Resilience, Governance, Onboarding & Admin:** [RESILIENCE_AND_DISASTER_RECOVERY.md](docs/scale/RESILIENCE_AND_DISASTER_RECOVERY.md), [ENTERPRISE_SECURITY_GOVERNANCE.md](docs/scale/ENTERPRISE_SECURITY_GOVERNANCE.md), [CITY_ONBOARDING_PLAYBOOK.md](docs/scale/CITY_ONBOARDING_PLAYBOOK.md), [PLATFORM_ADMINISTRATION.md](docs/scale/PLATFORM_ADMINISTRATION.md)
- **Testing & Priority Matrix:** [SCALABILITY_TEST_PLAN.md](docs/scale/SCALABILITY_TEST_PLAN.md), [SCALABILITY_RESULTS.md](docs/scale/SCALABILITY_RESULTS.md), [IMPLEMENTATION_PRIORITY_MATRIX.md](docs/scale/IMPLEMENTATION_PRIORITY_MATRIX.md) (`P0`–`P4` roadmap; modular monolith retained)

---

## Phase 15 Advanced AI Intelligence, Decision Support & Governance (`docs/ai-advanced/`)

- **Audit, Multimodal & Temporal Engines:** [AI_CAPABILITY_AUDIT.md](docs/ai-advanced/AI_CAPABILITY_AUDIT.md), [MULTIMODAL_EVIDENCE_INTELLIGENCE.md](docs/ai-advanced/MULTIMODAL_EVIDENCE_INTELLIGENCE.md), [TEMPORAL_FLOOD_INTELLIGENCE.md](docs/ai-advanced/TEMPORAL_FLOOD_INTELLIGENCE.md) ([temporal.py](services/backend/app/intelligence/temporal.py))
- **Decision Support, Graph & Grounded Assistant:** [RESPONSE_DECISION_SUPPORT.md](docs/ai-advanced/RESPONSE_DECISION_SUPPORT.md) ([decision_support.py](services/backend/app/intelligence/decision_support.py)), [FLOOD_INTELLIGENCE_ASSISTANT.md](docs/ai-advanced/FLOOD_INTELLIGENCE_ASSISTANT.md) ([assistant.py](services/backend/app/intelligence/assistant.py)), [INCIDENT_GRAPH_INTELLIGENCE.md](docs/ai-advanced/INCIDENT_GRAPH_INTELLIGENCE.md), [DIGITAL_TWIN_AI_INTEGRATION.md](docs/ai-advanced/DIGITAL_TWIN_AI_INTEGRATION.md)
- **Research, Fairness, Evaluation & Governance:** [PREDICTIVE_RISK_RESEARCH.md](docs/ai-advanced/PREDICTIVE_RISK_RESEARCH.md), [ADVANCED_FPI_DESIGN.md](docs/ai-advanced/ADVANCED_FPI_DESIGN.md), [HUMAN_IN_THE_LOOP_GOVERNANCE.md](docs/ai-advanced/HUMAN_IN_THE_LOOP_GOVERNANCE.md), [MODEL_EVALUATION_FRAMEWORK.md](docs/ai-advanced/MODEL_EVALUATION_FRAMEWORK.md), [AI_EXPERIMENT_WORKBENCH.md](docs/ai-advanced/AI_EXPERIMENT_WORKBENCH.md), [DATASET_AND_VALIDATION_REGISTER.md](docs/ai-advanced/DATASET_AND_VALIDATION_REGISTER.md), [AI_ROADMAP.md](docs/ai-advanced/AI_ROADMAP.md)

---

## Phase 16 Citizen Experience, Accessibility, Public Trust & Emergency UX (`docs/citizen-experience/`)

- **UX Audit, Home, Reporting & Map:** [UX_AUDIT.md](docs/citizen-experience/UX_AUDIT.md), [EMERGENCY_FIRST_HOME.md](docs/citizen-experience/EMERGENCY_FIRST_HOME.md), [REPORTING_EXPERIENCE.md](docs/citizen-experience/REPORTING_EXPERIENCE.md), [FLOOD_MAP_UX.md](docs/citizen-experience/FLOOD_MAP_UX.md)
- **Multilingual, Accessibility & Design System:** [MULTILINGUAL_ARCHITECTURE.md](docs/citizen-experience/MULTILINGUAL_ARCHITECTURE.md), [KANNADA_TRANSLATION_GLOSSARY.md](docs/citizen-experience/KANNADA_TRANSLATION_GLOSSARY.md), [ACCESSIBILITY_AUDIT.md](docs/citizen-experience/ACCESSIBILITY_AUDIT.md), [VISUAL_DESIGN_SYSTEM.md](docs/citizen-experience/VISUAL_DESIGN_SYSTEM.md)
- **Communication, Trust, Offline & Usability:** [EMERGENCY_COMMUNICATION_POLICY.md](docs/citizen-experience/EMERGENCY_COMMUNICATION_POLICY.md), [CITIZEN_TRUST_AND_PRIVACY.md](docs/citizen-experience/CITIZEN_TRUST_AND_PRIVACY.md), [OFFLINE_EXPERIENCE.md](docs/citizen-experience/OFFLINE_EXPERIENCE.md), [AUTHORITY_DASHBOARD_UX.md](docs/citizen-experience/AUTHORITY_DASHBOARD_UX.md), [USABILITY_TEST_PLAN.md](docs/citizen-experience/USABILITY_TEST_PLAN.md), [UX_TEST_RESULTS.md](docs/citizen-experience/UX_TEST_RESULTS.md), [CITIZEN_EXPERIENCE_ROADMAP.md](docs/citizen-experience/CITIZEN_EXPERIENCE_ROADMAP.md)

---

## Phase 17 Scientific Validation, Bengaluru Hydrology & Research Collaboration (`docs/scientific-validation/`)

- **Scientific Baseline & Bengaluru Context:** [SCIENTIFIC_FOUNDATION_AUDIT.md](docs/scientific-validation/SCIENTIFIC_FOUNDATION_AUDIT.md), [BENGALURU_FLOOD_RESEARCH.md](docs/scientific-validation/BENGALURU_FLOOD_RESEARCH.md), [DATASET_DISCOVERY_REGISTER.md](docs/scientific-validation/DATASET_DISCOVERY_REGISTER.md), [DATA_QUALITY_SCORECARD.md](docs/scientific-validation/DATA_QUALITY_SCORECARD.md)
- **Validation & Modelling Plans:** [GROUND_TRUTH_STRATEGY.md](docs/scientific-validation/GROUND_TRUTH_STRATEGY.md), [HYDROLOGICAL_MODEL_REVIEW.md](docs/scientific-validation/HYDROLOGICAL_MODEL_REVIEW.md), [FLOOD_PREDICTION_VALIDATION.md](docs/scientific-validation/FLOOD_PREDICTION_VALIDATION.md), [SATELLITE_FLOOD_OBSERVATION.md](docs/scientific-validation/SATELLITE_FLOOD_OBSERVATION.md), [FPI_SCIENTIFIC_VALIDATION.md](docs/scientific-validation/FPI_SCIENTIFIC_VALIDATION.md), [DIGITAL_TWIN_VALIDATION.md](docs/scientific-validation/DIGITAL_TWIN_VALIDATION.md)
- **Reproducibility, Ethics & Collaboration:** [REPRODUCIBLE_RESEARCH_WORKFLOW.md](docs/scientific-validation/REPRODUCIBLE_RESEARCH_WORKFLOW.md) ([reproducible_manifest.py](services/backend/app/intelligence/models/reproducible_manifest.py)), [RESEARCH_WORKBENCH_SPECIFICATION.md](docs/scientific-validation/RESEARCH_WORKBENCH_SPECIFICATION.md), [RESEARCH_COLLABORATION_OPPORTUNITIES.md](docs/scientific-validation/RESEARCH_COLLABORATION_OPPORTUNITIES.md), [RESEARCH_ETHICS_AND_GOVERNANCE.md](docs/scientific-validation/RESEARCH_ETHICS_AND_GOVERNANCE.md), [SCIENTIFIC_VALIDATION_ROADMAP.md](docs/scientific-validation/SCIENTIFIC_VALIDATION_ROADMAP.md)

---

## Phase 18 Unified Emergency Operations, Multi-Agency Coordination & Governance (`docs/emergency-operations/`)

- **EOC Architecture, Command & Coordination:** [OPERATIONS_ARCHITECTURE_AUDIT.md](docs/emergency-operations/OPERATIONS_ARCHITECTURE_AUDIT.md), [UNIFIED_COMMAND_CENTER.md](docs/emergency-operations/UNIFIED_COMMAND_CENTER.md), [MULTI_AGENCY_COORDINATION.md](docs/emergency-operations/MULTI_AGENCY_COORDINATION.md), [INCIDENT_COMMAND_LIFECYCLE.md](docs/emergency-operations/INCIDENT_COMMAND_LIFECYCLE.md) ([eoc_engine.py](services/backend/app/operations/eoc_engine.py), [eoc.py](services/backend/app/api/v1/eoc.py))
- **Teams, Tasks, Escalation, SitReps & Public Info:** [RESPONSE_TEAM_MANAGEMENT.md](docs/emergency-operations/RESPONSE_TEAM_MANAGEMENT.md), [TASK_AND_RESOURCE_MANAGEMENT.md](docs/emergency-operations/TASK_AND_RESOURCE_MANAGEMENT.md), [ESCALATION_ENGINE.md](docs/emergency-operations/ESCALATION_ENGINE.md), [SITUATION_REPORT_GENERATION.md](docs/emergency-operations/SITUATION_REPORT_GENERATION.md), [PUBLIC_INFORMATION_WORKFLOW.md](docs/emergency-operations/PUBLIC_INFORMATION_WORKFLOW.md)
- **Infrastructure, Field Ops, Handover, Recovery & Scenarios:** [CRITICAL_INFRASTRUCTURE_MONITORING.md](docs/emergency-operations/CRITICAL_INFRASTRUCTURE_MONITORING.md), [FIELD_OPERATIONS_DESIGN.md](docs/emergency-operations/FIELD_OPERATIONS_DESIGN.md), [SHIFT_HANDOVER.md](docs/emergency-operations/SHIFT_HANDOVER.md), [POST_EVENT_RECOVERY.md](docs/emergency-operations/POST_EVENT_RECOVERY.md), [SECURITY_AND_GOVERNANCE.md](docs/emergency-operations/SECURITY_AND_GOVERNANCE.md), [END_TO_END_OPERATIONAL_SCENARIOS.md](docs/emergency-operations/END_TO_END_OPERATIONAL_SCENARIOS.md), [TEST_REPORT.md](docs/emergency-operations/TEST_REPORT.md), [EMERGENCY_OPERATIONS_ROADMAP.md](docs/emergency-operations/EMERGENCY_OPERATIONS_ROADMAP.md)

## Phase 19 Advanced Analytics, Urban Flood Impact & Decision Insights (`docs/impact-analytics/`)

- **Audit, Architecture & City/Ward Intelligence:** [ANALYTICS_AUDIT.md](docs/impact-analytics/ANALYTICS_AUDIT.md), [ANALYTICS_DATA_ARCHITECTURE.md](docs/impact-analytics/ANALYTICS_DATA_ARCHITECTURE.md), [CITY_WIDE_ANALYTICS.md](docs/impact-analytics/CITY_WIDE_ANALYTICS.md), [WARD_LEVEL_INTELLIGENCE.md](docs/impact-analytics/WARD_LEVEL_INTELLIGENCE.md) ([impact_analytics.py](services/backend/app/analytics_engine/impact_analytics.py), [analytics.py](services/backend/app/api/v1/analytics.py))
- **Hotspots, Performance, Exposure, Rainfall & Preventive Insights:** [HISTORICAL_HOTSPOT_ANALYSIS.md](docs/impact-analytics/HISTORICAL_HOTSPOT_ANALYSIS.md), [RESPONSE_PERFORMANCE_METRICS.md](docs/impact-analytics/RESPONSE_PERFORMANCE_METRICS.md), [FLOOD_IMPACT_AND_EXPOSURE.md](docs/impact-analytics/FLOOD_IMPACT_AND_EXPOSURE.md), [RAINFALL_TREND_ANALYSIS.md](docs/impact-analytics/RAINFALL_TREND_ANALYSIS.md), [PREVENTIVE_PLANNING_INSIGHTS.md](docs/impact-analytics/PREVENTIVE_PLANNING_INSIGHTS.md)
- **Dashboards, Transparency, Assistant, Exports & Verification:** [AUTHORITY_ANALYTICS_DASHBOARD.md](docs/impact-analytics/AUTHORITY_ANALYTICS_DASHBOARD.md), [PUBLIC_TRANSPARENCY_ANALYTICS.md](docs/impact-analytics/PUBLIC_TRANSPARENCY_ANALYTICS.md), [AI_ANALYTICS_ASSISTANT.md](docs/impact-analytics/AI_ANALYTICS_ASSISTANT.md), [ANALYTICS_EXPORTS.md](docs/impact-analytics/ANALYTICS_EXPORTS.md), [DATA_QUALITY_GOVERNANCE.md](docs/impact-analytics/DATA_QUALITY_GOVERNANCE.md), [ANALYTICS_PERFORMANCE_RESULTS.md](docs/impact-analytics/ANALYTICS_PERFORMANCE_RESULTS.md), [ANALYTICS_SCENARIO_TESTS.md](docs/impact-analytics/ANALYTICS_SCENARIO_TESTS.md), [ANALYTICS_ROADMAP.md](docs/impact-analytics/ANALYTICS_ROADMAP.md)

## Phase 20 Global Standards, Geospatial Interoperability & Open Data Exchange (`docs/interoperability/`)

- **Overview, Architecture & CRS Policy:** [INTEROPERABILITY_OVERVIEW.md](docs/interoperability/INTEROPERABILITY_OVERVIEW.md), [STANDARDS_ASSESSMENT.md](docs/interoperability/STANDARDS_ASSESSMENT.md), [GEOSPATIAL_EXCHANGE_ARCHITECTURE.md](docs/interoperability/GEOSPATIAL_EXCHANGE_ARCHITECTURE.md), [CRS_AND_COORDINATE_POLICY.md](docs/interoperability/CRS_AND_COORDINATE_POLICY.md) ([interoperability.py](services/backend/app/api/v1/interoperability.py), [crs.py](services/backend/app/interoperability/transformations/crs.py))
- **Vector, Raster, Sensor & CAP v1.2 Standards:** [VECTOR_DATA_STANDARDS.md](docs/interoperability/VECTOR_DATA_STANDARDS.md), [RASTER_AND_SATELLITE_STANDARDS.md](docs/interoperability/RASTER_AND_SATELLITE_STANDARDS.md), [SENSOR_DATA_EXCHANGE.md](docs/interoperability/SENSOR_DATA_EXCHANGE.md), [EMERGENCY_ALERT_INTEROPERABILITY.md](docs/interoperability/EMERGENCY_ALERT_INTEROPERABILITY.md)
- **Contracts, Governance, Security, Conformance & Completion:** [API_CONTRACTS.md](docs/interoperability/API_CONTRACTS.md), [DATA_PROVENANCE_AND_GOVERNANCE.md](docs/interoperability/DATA_PROVENANCE_AND_GOVERNANCE.md), [INTEGRATION_SECURITY.md](docs/interoperability/INTEGRATION_SECURITY.md), [CONFORMANCE_TEST_PLAN.md](docs/interoperability/CONFORMANCE_TEST_PLAN.md), [CONFORMANCE_TEST_RESULTS.md](docs/interoperability/CONFORMANCE_TEST_RESULTS.md), [PROVIDER_ADAPTER_GUIDE.md](docs/interoperability/PROVIDER_ADAPTER_GUIDE.md), [PHASE_20_COMPLETION_REPORT.md](docs/interoperability/PHASE_20_COMPLETION_REPORT.md)

## Phase 21 Data Governance, Privacy, Regulatory Readiness & Responsible AI (`docs/governance/`)

- **Data Inventory, Classification, Privacy & Retention:** [GOVERNANCE_OVERVIEW.md](docs/governance/GOVERNANCE_OVERVIEW.md), [DATA_INVENTORY.md](docs/governance/DATA_INVENTORY.md), [DATA_CLASSIFICATION_POLICY.md](docs/governance/DATA_CLASSIFICATION_POLICY.md), [PRIVACY_AND_CONSENT_POLICY.md](docs/governance/PRIVACY_AND_CONSENT_POLICY.md), [LOCATION_AND_MEDIA_PRIVACY.md](docs/governance/LOCATION_AND_MEDIA_PRIVACY.md), [DATA_RETENTION_AND_DELETION.md](docs/governance/DATA_RETENTION_AND_DELETION.md) ([governance.py](services/backend/app/api/v1/governance.py), [retention_and_holds.py](services/backend/app/governance/retention_and_holds.py))
- **Regulatory, Responsible AI, Oversight & Third-Party:** [INDIA_REGULATORY_APPLICABILITY.md](docs/governance/INDIA_REGULATORY_APPLICABILITY.md), [RESPONSIBLE_AI_POLICY.md](docs/governance/RESPONSIBLE_AI_POLICY.md), [AI_MODEL_GOVERNANCE.md](docs/governance/AI_MODEL_GOVERNANCE.md), [AI_EXPLAINABILITY_AND_FAIRNESS.md](docs/governance/AI_EXPLAINABILITY_AND_FAIRNESS.md), [HUMAN_OVERSIGHT_POLICY.md](docs/governance/HUMAN_OVERSIGHT_POLICY.md), [THIRD_PARTY_AND_DATASET_GOVERNANCE.md](docs/governance/THIRD_PARTY_AND_DATASET_GOVERNANCE.md)
- **Security, Incident Response & Verification:** [SECURITY_GOVERNANCE.md](docs/governance/SECURITY_GOVERNANCE.md), [SECURITY_INCIDENT_RESPONSE.md](docs/governance/SECURITY_INCIDENT_RESPONSE.md), [GOVERNANCE_TEST_REPORT.md](docs/governance/GOVERNANCE_TEST_REPORT.md), [PHASE_21_COMPLETION_REPORT.md](docs/governance/PHASE_21_COMPLETION_REPORT.md)

## Phase 22 Smart City & Government Integration Readiness (`docs/government-integration/`)

- **Stakeholders, Gateway & Handoff:** [GOVERNMENT_INTEGRATION_OVERVIEW.md](docs/government-integration/GOVERNMENT_INTEGRATION_OVERVIEW.md), [STAKEHOLDER_SYSTEM_ASSESSMENT.md](docs/government-integration/STAKEHOLDER_SYSTEM_ASSESSMENT.md), [PROVIDER_CAPABILITY_MATRIX.md](docs/government-integration/PROVIDER_CAPABILITY_MATRIX.md), [GOVERNMENT_GATEWAY_ARCHITECTURE.md](docs/government-integration/GOVERNMENT_GATEWAY_ARCHITECTURE.md), [MUNICIPAL_COMPLAINT_HANDOFF.md](docs/government-integration/MUNICIPAL_COMPLAINT_HANDOFF.md) ([government_gateway.py](services/backend/app/api/v1/government_gateway.py), [registry.py](services/backend/app/government_gateway/core/registry.py))
- **Routing, EOC Exchange, Events & Data Bridge:** [MULTI_AGENCY_ROUTING.md](docs/government-integration/MULTI_AGENCY_ROUTING.md), [EMERGENCY_OPERATIONS_EXCHANGE.md](docs/government-integration/EMERGENCY_OPERATIONS_EXCHANGE.md), [EVENT_AND_WEBHOOK_ARCHITECTURE.md](docs/government-integration/EVENT_AND_WEBHOOK_ARCHITECTURE.md), [GOVERNMENT_DATA_EXCHANGE.md](docs/government-integration/GOVERNMENT_DATA_EXCHANGE.md)
- **RBAC, Security, Simulator & Readiness:** [AUTHORIZATION_AND_ACCESS_MODEL.md](docs/government-integration/AUTHORIZATION_AND_ACCESS_MODEL.md), [INTEGRATION_SECURITY.md](docs/government-integration/INTEGRATION_SECURITY.md), [INTEGRATION_SIMULATOR_GUIDE.md](docs/government-integration/INTEGRATION_SIMULATOR_GUIDE.md), [TEST_PLAN_AND_RESULTS.md](docs/government-integration/TEST_PLAN_AND_RESULTS.md), [BLOCKERS_AND_AUTHORIZATION_REQUIREMENTS.md](docs/government-integration/BLOCKERS_AND_AUTHORIZATION_REQUIREMENTS.md), [PHASE_22_COMPLETION_REPORT.md](docs/government-integration/PHASE_22_COMPLETION_REPORT.md)

## Phase 23 Reliability Engineering, HA, Disaster Recovery & Business Continuity (`docs/reliability/`)

- **SRE Overview, Gap Audit, SLOs & FMEA:** [RELIABILITY_OVERVIEW.md](docs/reliability/RELIABILITY_OVERVIEW.md), [RELIABILITY_GAP_ANALYSIS.md](docs/reliability/RELIABILITY_GAP_ANALYSIS.md), [SERVICE_LEVEL_OBJECTIVES.md](docs/reliability/SERVICE_LEVEL_OBJECTIVES.md), [FAILURE_MODE_ANALYSIS.md](docs/reliability/FAILURE_MODE_ANALYSIS.md) ([reliability.py](services/backend/app/api/v1/reliability.py), [recovery.py](services/backend/app/reliability/recovery.py))
- **Resilience, DB, Queues, Mobile & Continuity:** [BACKEND_RESILIENCE.md](docs/reliability/BACKEND_RESILIENCE.md), [DATABASE_RELIABILITY.md](docs/reliability/DATABASE_RELIABILITY.md), [QUEUE_AND_WORKER_RECOVERY.md](docs/reliability/QUEUE_AND_WORKER_RECOVERY.md), [MOBILE_OFFLINE_RESILIENCE.md](docs/reliability/MOBILE_OFFLINE_RESILIENCE.md), [DASHBOARD_CONTINUITY.md](docs/reliability/DASHBOARD_CONTINUITY.md), [AI_AND_EXTERNAL_SERVICE_FALLBACKS.md](docs/reliability/AI_AND_EXTERNAL_SERVICE_FALLBACKS.md)
- **Storage, DR, Backup Drill, Observability & Tests:** [STORAGE_RECOVERY.md](docs/reliability/STORAGE_RECOVERY.md), [DISASTER_RECOVERY_PLAN.md](docs/reliability/DISASTER_RECOVERY_PLAN.md), [BACKUP_AND_RESTORE_RUNBOOK.md](docs/reliability/BACKUP_AND_RESTORE_RUNBOOK.md), [DEPLOYMENT_AND_ROLLBACK.md](docs/reliability/DEPLOYMENT_AND_ROLLBACK.md), [OBSERVABILITY_AND_ALERTING.md](docs/reliability/OBSERVABILITY_AND_ALERTING.md), [LOAD_AND_FAILURE_TEST_RESULTS.md](docs/reliability/LOAD_AND_FAILURE_TEST_RESULTS.md), [PHASE_23_COMPLETION_REPORT.md](docs/reliability/PHASE_23_COMPLETION_REPORT.md)

## Phase 24 Cybersecurity, Penetration Testing, Threat Modeling & Zero-Trust (`docs/security/`)

- **Assets, STRIDE & Zero-Trust Architecture:** [SECURITY_OVERVIEW.md](docs/security/SECURITY_OVERVIEW.md), [SECURITY_ASSET_INVENTORY.md](docs/security/SECURITY_ASSET_INVENTORY.md), [THREAT_MODEL.md](docs/security/THREAT_MODEL.md), [ZERO_TRUST_ARCHITECTURE.md](docs/security/ZERO_TRUST_ARCHITECTURE.md), [IDENTITY_AND_ACCESS_SECURITY.md](docs/security/IDENTITY_AND_ACCESS_SECURITY.md) ([security_ops.py](services/backend/app/api/v1/security_ops.py), [guards.py](services/backend/app/security/guards.py))
- **AppSec, Media, Infra, Web/Mobile, AI & Real-Time:** [API_SECURITY_ASSESSMENT.md](docs/security/API_SECURITY_ASSESSMENT.md), [MEDIA_AND_UPLOAD_SECURITY.md](docs/security/MEDIA_AND_UPLOAD_SECURITY.md), [DATABASE_AND_INFRASTRUCTURE_SECURITY.md](docs/security/DATABASE_AND_INFRASTRUCTURE_SECURITY.md), [WEB_AND_MOBILE_SECURITY.md](docs/security/WEB_AND_MOBILE_SECURITY.md), [AI_MODEL_SECURITY.md](docs/security/AI_MODEL_SECURITY.md), [WEBSOCKET_AND_WEBHOOK_SECURITY.md](docs/security/WEBSOCKET_AND_WEBHOOK_SECURITY.md), [SECRETS_AND_SUPPLY_CHAIN_SECURITY.md](docs/security/SECRETS_AND_SUPPLY_CHAIN_SECURITY.md)
- **Monitoring, Pen-Test Plan, Findings, IR & Verification:** [SECURITY_MONITORING.md](docs/security/SECURITY_MONITORING.md), [PENETRATION_TEST_PLAN.md](docs/security/PENETRATION_TEST_PLAN.md), [SECURITY_FINDINGS_REGISTER.md](docs/security/SECURITY_FINDINGS_REGISTER.md), [SECURITY_INCIDENT_RESPONSE.md](docs/security/SECURITY_INCIDENT_RESPONSE.md), [AUTOMATED_SECURITY_TEST_RESULTS.md](docs/security/AUTOMATED_SECURITY_TEST_RESULTS.md), [PHASE_24_COMPLETION_REPORT.md](docs/security/PHASE_24_COMPLETION_REPORT.md)

## Phase 25 Real-World Pilot Readiness, Usability & Field Validation (`docs/field-pilot/`)

- **Readiness, Area Selection & Hypotheses:** [PILOT_READINESS_ASSESSMENT.md](docs/field-pilot/PILOT_READINESS_ASSESSMENT.md), [BENGALURU_PILOT_SCOPE.md](docs/field-pilot/BENGALURU_PILOT_SCOPE.md), [PILOT_AREA_SELECTION.md](docs/field-pilot/PILOT_AREA_SELECTION.md), [PILOT_OBJECTIVES_AND_HYPOTHESES.md](docs/field-pilot/PILOT_OBJECTIVES_AND_HYPOTHESES.md) ([field_pilot.py](services/backend/app/api/v1/field_pilot.py), [demo_validation.py](services/backend/app/field_pilot/demo_validation.py))
- **Usability, Operations, Data Quality & FPI:** [CITIZEN_USABILITY_TEST_PLAN.md](docs/field-pilot/CITIZEN_USABILITY_TEST_PLAN.md), [AUTHORITY_USABILITY_TEST_PLAN.md](docs/field-pilot/AUTHORITY_USABILITY_TEST_PLAN.md), [FIELD_OPERATIONS_VALIDATION.md](docs/field-pilot/FIELD_OPERATIONS_VALIDATION.md), [DATA_QUALITY_AND_GROUND_TRUTH.md](docs/field-pilot/DATA_QUALITY_AND_GROUND_TRUTH.md), [FPI_VALIDATION_PLAN.md](docs/field-pilot/FPI_VALIDATION_PLAN.md), [ACCESSIBILITY_VALIDATION.md](docs/field-pilot/ACCESSIBILITY_VALIDATION.md)
- **Ethics, Playbook, Demo Mode, Results & Sign-Off:** [PILOT_METRICS_AND_SUCCESS_CRITERIA.md](docs/field-pilot/PILOT_METRICS_AND_SUCCESS_CRITERIA.md), [PRIVACY_AND_RESEARCH_ETHICS.md](docs/field-pilot/PRIVACY_AND_RESEARCH_ETHICS.md), [FEEDBACK_AND_ISSUE_MANAGEMENT.md](docs/field-pilot/FEEDBACK_AND_ISSUE_MANAGEMENT.md), [PILOT_OPERATIONS_PLAYBOOK.md](docs/field-pilot/PILOT_OPERATIONS_PLAYBOOK.md), [DEMONSTRATION_MODE_GUIDE.md](docs/field-pilot/DEMONSTRATION_MODE_GUIDE.md), [END_TO_END_VALIDATION_RESULTS.md](docs/field-pilot/END_TO_END_VALIDATION_RESULTS.md), [PILOT_RISK_REGISTER.md](docs/field-pilot/PILOT_RISK_REGISTER.md), [PHASE_25_COMPLETION_REPORT.md](docs/field-pilot/PHASE_25_COMPLETION_REPORT.md)

## Phase 26 Independent Final Product Audit, QA & Acceptance (`docs/final-audit/`)

- **Product Truth Matrix & Workflows:** [FINAL_PRODUCT_AUDIT.md](docs/final-audit/FINAL_PRODUCT_AUDIT.md), [FEATURE_IMPLEMENTATION_MATRIX.md](docs/final-audit/FEATURE_IMPLEMENTATION_MATRIX.md), [CITIZEN_WORKFLOW_TEST_RESULTS.md](docs/final-audit/CITIZEN_WORKFLOW_TEST_RESULTS.md), [AUTHORITY_WORKFLOW_TEST_RESULTS.md](docs/final-audit/AUTHORITY_WORKFLOW_TEST_RESULTS.md) ([test_phase26_final_qa.py](services/backend/app/tests/test_phase26_final_qa.py))
- **Quality, AI, Twin, UX, Security & Performance:** [AI_QUALITY_AUDIT.md](docs/final-audit/AI_QUALITY_AUDIT.md), [DIGITAL_TWIN_AUDIT.md](docs/final-audit/DIGITAL_TWIN_AUDIT.md), [UI_UX_FINAL_AUDIT.md](docs/final-audit/UI_UX_FINAL_AUDIT.md), [ACCESSIBILITY_AUDIT.md](docs/final-audit/ACCESSIBILITY_AUDIT.md), [SECURITY_AND_PRIVACY_AUDIT.md](docs/final-audit/SECURITY_AND_PRIVACY_AUDIT.md), [PERFORMANCE_AUDIT.md](docs/final-audit/PERFORMANCE_AUDIT.md)
- **Gates, Demo Readiness, Scorecard & Sign-Off:** [AUTOMATED_TEST_RESULTS.md](docs/final-audit/AUTOMATED_TEST_RESULTS.md), [KNOWN_ISSUES_AND_LIMITATIONS.md](docs/final-audit/KNOWN_ISSUES_AND_LIMITATIONS.md), [DEMONSTRATION_READINESS.md](docs/final-audit/DEMONSTRATION_READINESS.md), [FINAL_PRODUCT_SCORECARD.md](docs/final-audit/FINAL_PRODUCT_SCORECARD.md), [RELEASE_ACCEPTANCE_CHECKLIST.md](docs/final-audit/RELEASE_ACCEPTANCE_CHECKLIST.md), [PHASE_26_COMPLETION_REPORT.md](docs/final-audit/PHASE_26_COMPLETION_REPORT.md)

## Phase 27 Final Release Engineering & Project Handover (`docs/final-release/`)

- **Release Summary, Architecture & Runbooks:** [FINAL_RELEASE_REPORT.md](docs/final-release/FINAL_RELEASE_REPORT.md), [DEPLOYMENT_ARCHITECTURE.md](docs/final-release/DEPLOYMENT_ARCHITECTURE.md), [ENVIRONMENT_CONFIGURATION.md](docs/final-release/ENVIRONMENT_CONFIGURATION.md), [PRODUCTION_DEPLOYMENT_RUNBOOK.md](docs/final-release/PRODUCTION_DEPLOYMENT_RUNBOOK.md), [STAGING_DEPLOYMENT_RUNBOOK.md](docs/final-release/STAGING_DEPLOYMENT_RUNBOOK.md), [DATABASE_BACKUP_RESTORE.md](docs/final-release/DATABASE_BACKUP_RESTORE.md), [ROLLBACK_RUNBOOK.md](docs/final-release/ROLLBACK_RUNBOOK.md)
- **Mobile Readiness, CI/CD, Monitoring & Demo Safety:** [ANDROID_RELEASE_GUIDE.md](docs/final-release/ANDROID_RELEASE_GUIDE.md), [IOS_RELEASE_READINESS.md](docs/final-release/IOS_RELEASE_READINESS.md), [CI_CD_GUIDE.md](docs/final-release/CI_CD_GUIDE.md), [MONITORING_AND_ALERTING.md](docs/final-release/MONITORING_AND_ALERTING.md), [DEMO_ENVIRONMENT_GUIDE.md](docs/final-release/DEMO_ENVIRONMENT_GUIDE.md), [JUDGE_DEMO_QUICKSTART.md](docs/final-release/JUDGE_DEMO_QUICKSTART.md)
- **Verification, Limitations, Handover & Release Notes:** [FINAL_E2E_TEST_REPORT.md](docs/final-release/FINAL_E2E_TEST_REPORT.md), [KNOWN_LIMITATIONS.md](docs/final-release/KNOWN_LIMITATIONS.md), [SECURITY_HANDOVER.md](docs/final-release/SECURITY_HANDOVER.md), [OPERATIONS_HANDOVER.md](docs/final-release/OPERATIONS_HANDOVER.md), [PROJECT_STRUCTURE_GUIDE.md](docs/final-release/PROJECT_STRUCTURE_GUIDE.md), [RELEASE_NOTES.md](docs/final-release/RELEASE_NOTES.md), [FINAL_HANDOVER_CHECKLIST.md](docs/final-release/FINAL_HANDOVER_CHECKLIST.md)

---

## Post-Release Improvement Sprint (`docs/post-release-improvements/`)

- **Problem Audit, Changelog & API/DB Spec:** [PROBLEM_AND_SOLUTION_AUDIT.md](docs/post-release-improvements/PROBLEM_AND_SOLUTION_AUDIT.md), [CHANGELOG_POST_RELEASE_SPRINT.md](docs/post-release-improvements/CHANGELOG_POST_RELEASE_SPRINT.md), [DATABASE_MIGRATION_AND_API_UPDATES.md](docs/post-release-improvements/DATABASE_MIGRATION_AND_API_UPDATES.md) ([0009_post_release_sprint.py](services/backend/alembic/versions/0009_post_release_sprint.py), [sprint_intelligence.py](services/backend/app/api/v1/sprint_intelligence.py))
- **Evidence Authenticity, Glare Mitigation & Corroboration:** [EVIDENCE_AUTHENTICITY_AND_CAMERA_SPEC.md](docs/post-release-improvements/EVIDENCE_AUTHENTICITY_AND_CAMERA_SPEC.md), [FLOOD_SEVERITY_AND_GLARE_MITIGATION.md](docs/post-release-improvements/FLOOD_SEVERITY_AND_GLARE_MITIGATION.md), [CROWD_CORROBORATION_ARCHITECTURE.md](docs/post-release-improvements/CROWD_CORROBORATION_ARCHITECTURE.md), [AUTHORITY_VERIFICATION_WORKFLOW_UX.md](docs/post-release-improvements/AUTHORITY_VERIFICATION_WORKFLOW_UX.md)
- **Messaging Channels, Safe Routes, Offline Queue & Snapping:** [MESSAGING_CHANNEL_INTEGRATION_SPEC.md](docs/post-release-improvements/MESSAGING_CHANNEL_INTEGRATION_SPEC.md), [CITIZEN_SAFE_ROUTE_AND_DISCOVERY.md](docs/post-release-improvements/CITIZEN_SAFE_ROUTE_AND_DISCOVERY.md), [RAINFALL_AND_PREDICTIVE_CONTEXT_DESIGN.md](docs/post-release-improvements/RAINFALL_AND_PREDICTIVE_CONTEXT_DESIGN.md), [OFFLINE_QUEUE_AND_MEDIA_OPTIMIZATION.md](docs/post-release-improvements/OFFLINE_QUEUE_AND_MEDIA_OPTIMIZATION.md), [LOCATION_SNAPPING_AND_GEOCODING_HARDENING.md](docs/post-release-improvements/LOCATION_SNAPPING_AND_GEOCODING_HARDENING.md)
- **Scientific Validation, Privacy, Demo & Acceptance Audit:** [AI_VALIDATION_DATASET_AND_EVALUATION.md](docs/post-release-improvements/AI_VALIDATION_DATASET_AND_EVALUATION.md), [PRIVACY_AND_ANTI_ABUSE_GUARDRAILS.md](docs/post-release-improvements/PRIVACY_AND_ANTI_ABUSE_GUARDRAILS.md), [DEMO_AND_JUDGES_GUIDE.md](docs/post-release-improvements/DEMO_AND_JUDGES_GUIDE.md), [POST_RELEASE_TEST_REPORT.md](docs/post-release-improvements/POST_RELEASE_TEST_REPORT.md), [FINAL_ACCEPTANCE_REPORT.md](docs/post-release-improvements/FINAL_ACCEPTANCE_REPORT.md), [SCENARIO_TRACEABILITY.md](docs/post-release-improvements/SCENARIO_TRACEABILITY.md), [IMPLEMENTATION_SUMMARY.md](docs/post-release-improvements/IMPLEMENTATION_SUMMARY.md), [KNOWN_LIMITATIONS.md](docs/post-release-improvements/KNOWN_LIMITATIONS.md) ([test_post_release_sprint.py](services/backend/app/tests/test_post_release_sprint.py))

#   H a c k t h o n  
 