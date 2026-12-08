# FLOODGUARD — Urban Flood Intelligence & Response Orchestration Platform

> **Tagline:** Predict. Understand. Prioritize. Respond. Prevent.  
> **Initial Focus:** Bengaluru, India  
> **Current Milestone:** Phase 0 (Workspace Foundation) & Phase 1 (Complete UI/UX + Centralized Mock Demonstration)

---

## Workspace Structure

```text
├── apps/
│   ├── citizen-app/            # React Native + Expo + TypeScript (11 screens, 5-tab nav)
│   └── authority-dashboard/    # React + Vite + TypeScript + Three.js (18 screens + 3D Twin)
├── packages/
│   ├── design-system/          # Shared tokens, deep-navy & citizen-light palettes, severity/status meta
│   └── shared/                 # Domain entities, Bengaluru synthetic seed, FPI engine, mock service
├── services/
│   └── backend/                # Phase 2 API boundary placeholder
├── docs/
│   ├── ARCHITECTURE.md         # Phase 0 architecture & design decisions
│   └── TEST_REPORT.md          # Phase 1 automated & E2E verification report
└── assets/                     # Asset directory
```

---

## Exact Commands to Run

From the repository root (`c:\Users\tammi\Downloads\Projects\Hackthon`), on Windows PowerShell use `npm.cmd`:

### 1. Install Dependencies
```powershell
npm.cmd install
```

### 2. Run Authority Command Dashboard (http://localhost:5173)
```powershell
npm.cmd --workspace=@floodguard/authority-dashboard run dev
```

### 3. Run Citizen Mobile App (Expo Web: http://localhost:8082)
```powershell
npm.cmd --workspace=@floodguard/citizen-app run web
```
*(Or `npm.cmd --workspace=@floodguard/citizen-app start` to launch Expo Go QR code for iOS/Android.)*

### 4. Run Tests, Typechecks & Production Build
```powershell
npm.cmd --workspace=@floodguard/shared test
npm.cmd --workspace=@floodguard/authority-dashboard run build
npm.cmd --workspace=@floodguard/citizen-app run typecheck
```

---

## Demonstration Workflow (Citizen ↔ Authority Live Sync)

1. Open **Citizen App** (`http://localhost:8082`) and sign in (or continue as Guest).
2. Tap the prominent center **Report** tab, attach a simulated camera photo, pick a Bengaluru ward/pin, enter details, and submit.
3. Open **Authority Dashboard** (`http://localhost:5173`) and enter as **Command Officer**.
4. Observe the newly submitted report in **Command Overview** and **Incident Priority Queue**.
5. Open **Incident Detail & Review** to **Verify**, **Assign Team**, **Add Response Note**, **Merge/Split**, or **Prepare Complaint**.
6. Switch back to the **Citizen App** -> **My Reports** -> open the report to see the live **Authority Acknowledgement**, assigned team, and response timeline updates.
