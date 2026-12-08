# FLOODGUARD — Urban Flood Intelligence & Response Orchestration Platform

> **Tagline:** Predict. Understand. Prioritize. Respond. Prevent.  
> **Initial Focus:** Bengaluru, India  
> **Current Milestone:** Phase 2 Complete (Full-Stack FastAPI + PostgreSQL + WebSockets + React Native Citizen App + React/Three.js Authority Dashboard)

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
5. Watch the **Citizen App -> My Reports -> Report Details** timeline update live with **Authority Acknowledgement**, assigned team, and response note.
