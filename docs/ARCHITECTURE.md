# FLOODGUARD — Phase 0 Architecture & Implementation Plan

> **Tagline:** Predict. Understand. Prioritize. Respond. Prevent.  
> **Initial Focus:** Bengaluru, India  
> **Scope:** Phase 0 (Workspace Foundation) & Phase 1 (Complete UI/UX + Centralized Mock Demonstration Environment)

---

## 1. Workspace Inspection Findings

- Initial inspection of `c:\Users\tammi\Downloads\Projects\Hackthon` confirmed an empty workspace with no pre-existing frontend, backend, or asset files.
- Verified runtime toolchain:
  - **Node.js:** `v24.20.0`
  - **npm / npx:** `11.19.0` (invoked via `npm.cmd` / `npx.cmd` in Windows PowerShell due to execution policy restrictions on `.ps1` shims)
  - **Git:** `2.56.0`
  - **Python:** `3.12.10`

---

## 2. Monorepo & Directory Architecture

```text
floodguard/ (workspace root)
├── package.json                  # npm workspaces root + unified scripts
├── tsconfig.base.json            # shared TypeScript compiler strictness & paths
├── apps/
│   ├── citizen-app/              # React Native + Expo + TypeScript (Mobile & Web)
│   └── authority-dashboard/      # React + Vite + TypeScript + Three.js (Operations Web)
├── packages/
│   ├── design-system/            # Cross-platform design tokens, theme & UI primitives
│   └── shared/                   # Domain types, Bengaluru synthetic data & mock service layer
├── services/
│   └── backend/                  # Phase 2 placeholder & API contract boundary documentation
├── docs/
│   ├── ARCHITECTURE.md           # This architecture & design blueprint
│   └── TEST_REPORT.md            # Phase 1 verification, test results & limitations
└── assets/                       # Brand SVG assets, architectural diagrams & demo visuals
```

### Architectural Rationale
1. **npm Workspaces** avoids introducing extra package managers (`pnpm`/`yarn`) while providing clean cross-package TypeScript imports (`@floodguard/shared`, `@floodguard/design-system`) directly usable by both Vite and Expo Metro bundler.
2. **Single Source of Truth in `@floodguard/shared`**: Both the Citizen App and Authority Dashboard import identical domain models, Bengaluru ward metadata, Flood Priority Index (FPI) calculations, and the `FloodGuardMockService` interface. No duplicate hardcoded incident lists exist across apps.
3. **Cross-App Demo Synchronization**: In local development, the Vite dev server for `authority-dashboard` exposes a lightweight dev-only memory bridge (`/__demo_sync`) while `packages/shared` falls back gracefully to `localStorage` + `BroadcastChannel`. This enables a true end-to-end demo where a report submitted in `citizen-app` appears immediately in `authority-dashboard`, and operator actions update the citizen's timeline in real time — without implementing a Phase 2 backend.

---

## 3. Frontend Technology Choices

### A. Citizen Mobile Application (`apps/citizen-app`)
- **Core:** React Native + Expo (`expo`, `react-native`, `react-native-web`) + TypeScript.
- **Navigation:** Custom accessible state/route navigation with a persistent 5-tab bottom bar (`Home | Map | Report | My Reports | Profile`) plus full-screen flows (`Splash`, `Onboarding`, `Auth`, `Report Confirmation`, `Report Details`, `Alerts`).
- **Geospatial Map:** Custom interactive pan/zoom vector/grid geospatial map of Bengaluru wards, lakes, arterial roads, and live demo markers (built with `react-native-svg` / web-compatible touch & pointer gestures) so it runs identically on web, Android, and iOS without fragile third-party native map API keys.
- **Visual Direction:** Light-first high-legibility clinical emergency aesthetic (`#F8FAFC` / `#FFFFFF` surfaces, `#0A1628` high-contrast typography, `#0284C7` / `#06B6D4` electric cyan-blue accents, high-contrast severity badges with icons & text labels).

### B. Authority Command Dashboard (`apps/authority-dashboard`)
- **Core:** React 19 + Vite + TypeScript.
- **Styling:** CSS custom properties driven by `@floodguard/design-system` tokens + modular utility/component CSS for crisp deep-navy operational UI without runtime CSS-in-JS overhead.
- **Icons:** `lucide-react` for consistent, accessible operational iconography.
- **2D Map:** Interactive multi-layer Bengaluru Operational GIS Canvas (SVG + CSS zoom/pan/layer toggles for Wards, Stormwater Drains, Lakes, Historical Hotspots, Active Teams, Incident Clusters, and Simulated Rainfall Overlay).
- **3D Digital Twin:** `three` + `@react-three/fiber` + `@react-three/drei` rendering a lightweight procedural Bengaluru terrain & Bellandur–Koramangala urban basin with elevation contours, building blocks, arterial roads, dynamic rainfall particles, adjustable scenario water plane, OrbitControls, and interactive clickable 3D incident markers.

---

## 4. Navigation Architecture

### Citizen App Navigation
- **Pre-App Stack:** `Splash` -> `Onboarding` (skippable, language & location explanation) -> `Auth` (Sign In / Register / Continue as Guest)
- **Main 5-Tab Shell:**
  1. `Home` (Local status, Forecast vs. Confirmed Incidents, Quick Alerts preview, prominent Report CTA)
  2. `Map` (Interactive Bengaluru demo flood map, severity/category/status filters, legend, bottom sheet)
  3. `Report` (Prominent center elevated tab — Camera/gallery evidence, category, GPS/manual pin, voice-to-text mock, consent)
  4. `My Reports` (Search, status filter chips, report cards -> pushes `Report Details`)
  5. `Profile` (User info, language EN/KN/HI, permissions, notification preferences, privacy, emergency guidance)
- **Secondary Modals/Views:** `Report Confirmation`, `Report Details`, `Alerts Center` (accessible from Home bell & Profile).

### Authority Dashboard Navigation (18 Screens)
Organized into a collapsible dark-navy operational sidebar grouped by mission domain:
- **Operations:** `Command Overview`, `Live Incident Map` (with 2D/3D switcher), `3D Digital Twin`, `Incident Priority Queue`, `Incident Detail & Evidence Review`
- **Intelligence & Triage:** `AI Intelligence Assessment`, `Duplicate Incident Review`, `Jurisdiction Recommendation`
- **Dispatch & Civic Action:** `Team Assignment`, `Response Timeline`, `Complaint Gateway`
- **Analytics & Planning:** `Ward Analytics`, `Historical Flood Hotspots`
- **Platform & Governance:** `Data-Source Monitoring`, `Model Performance & Evaluation`, `User & Role Management`, `Audit Logs`, `System Settings`
- **Auth Gate:** `Authority Login` screen with role-based demo accounts.

---

## 5. Component Architecture

```text
@floodguard/design-system
├── tokens.ts        # Colors, typography, spacing, radii, shadows, z-index, severity metadata
├── web.css          # CSS variables & base theme styles for Authority Dashboard
└── primitives       # Shared status badges, severity labels, formatting helpers

@floodguard/shared
├── types.ts         # Strongly typed domain entities (13 core entities)
├── data/
│   ├── bengaluruWards.ts    # Realistic Bengaluru wards, hotspots, departments, teams
│   └── initialSeed.ts       # Cohesive, internally consistent synthetic incidents & reports
├── engine/
│   └── priorityEngine.ts    # Transparent Flood Priority Index (FPI) formula & explanation
└── services/
    └── mockService.ts       # IFloodGuardService interface + MockFloodGuardService implementation
```

---

## 6. Design Tokens Summary

- **Authority Canvas:** `#060D1A` (deep abyssal navy), `#0B1528` (card surface), `#111F38` (elevated panel), `#1E3252` (hairline border)
- **Citizen Canvas:** `#F4F7FB` (soft slate background), `#FFFFFF` (card surface), `#E2E8F0` (border)
- **Brand & Accents:** `#06B6D4` (Electric Cyan), `#0EA5E9` (Sky Action Blue), `#0D9488` (Restrained Teal)
- **Severity Palette (Always paired with Icon + Text Label):**
  - `Critical`: `#EF4444` (Red)
  - `High`: `#F97316` (Orange)
  - `Medium`: `#F59E0B` (Amber)
  - `Low`: `#10B981` (Emerald)
- **Typography:** `Inter` / `Plus Jakarta Sans` / `JetBrains Mono` (for incident IDs, coordinates, timestamps, FPI scores).

---

## 7. Mock Data Strategy & Honesty Guardrails

- All data represents a **clearly labelled synthetic Bengaluru demonstration scenario** (e.g., Bellandur, Koramangala 4th Block, Silk Board Junction, HSR Layout, Whitefield, Indiranagar, Hebbal, Manyata Tech Park).
- Every simulated map, AI assessment, 3D water level, and external sensor feed carries explicit non-operational demonstration disclaimers:
  - AI assessments are marked **"AI Decision Support Recommendation — Requires Human Verification"**.
  - 3D Digital Twin is marked **"Demonstration Simulation — Not a Validated Hydrodynamic Model"**.
  - External feeds (IMD, KSNDMC, BBMP CCTV, IoT gauges) show **"Simulated / Not Connected"** in Data-Source Monitoring.

---

## 8. Future API Integration Boundaries (Phase 2+)

`IFloodGuardService` in `@floodguard/shared` defines clean async-compatible contracts (`listIncidents`, `submitCitizenReport`, `verifyIncident`, `rejectIncident`, `mergeIncidents`, `splitIncident`, `assignTeam`, `updateIncidentStatus`, `addResponseNote`, `createComplaint`, `closeOrReopenIncident`, `subscribe`).
In Phase 2, `MockFloodGuardService` can be swapped via dependency injection with `RestFloodGuardService` pointing to `services/backend` (FastAPI / Node API + PostgreSQL/PostGIS + AI Inference Workers) without changing UI components.
