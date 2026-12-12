"""
Phase 23 Dependency Criticality Classification & Honest Service Level Objectives (SLOs).
Strictly distinguishes proposed target SLOs from measured in-process runtime metrics.
"""
from typing import Any

from app.core.logging import metrics_tracker

DEPENDENCY_CATALOG: list[dict[str, str]] = [
    {
        "component": "PostgreSQL / PostGIS Database",
        "criticality": "CRITICAL",
        "degraded_behavior": "App becomes read-degraded; readiness /health/ready returns 503; Citizen App preserves offline local drafts.",
        "protection": "pool_size=10, max_overflow=20, pool_timeout=15s, pool_recycle=1800s, statement_timeout=15000ms, pool_pre_ping.",
    },
    {
        "component": "Authentication & RBAC Core (JWT / Argon2id)",
        "criticality": "CRITICAL",
        "degraded_behavior": "Token refresh failures force clean re-auth prompt without wiping local unsent citizen report drafts.",
        "protection": "Stateless JWT verification, constant-time signature checks, bounded login rate limit.",
    },
    {
        "component": "Object / Local Media Storage",
        "criticality": "IMPORTANT",
        "degraded_behavior": "Citizen text/GPS emergency report MUST still commit cleanly even if optional photo upload fails.",
        "protection": "MIME magic validation, size limits, transactional DB rollback on disk failure, orphan scan.",
    },
    {
        "component": "WebSocket & Notification Delivery",
        "criticality": "IMPORTANT",
        "degraded_behavior": "Authority Dashboard switches to REST polling recovery (`refreshAll` on reconnect) + surfaces stale warning.",
        "protection": "25s keepalive heartbeat, exponential backoff + jitter reconnect, deduplicated event_id cache.",
    },
    {
        "component": "AI Inference Pipeline (10-Stage Triage)",
        "criticality": "OPTIONAL",
        "degraded_behavior": "Incident created with explicit AI unavailable/failed status; operators verify manually without AI.",
        "protection": "Non-blocking BackgroundTasks, caught stage exceptions, stuck-job detection, manual retry recovery.",
    },
    {
        "component": "External Weather, Satellite & Municipal Adapters",
        "criticality": "OPTIONAL",
        "degraded_behavior": "Core flood reporting continues unaffected; sources report DEGRADED/STALE/NOT_CONNECTED cleanly.",
        "protection": "Circuit breaker (3 failures -> 120s cooldown), rate limits, 10–12s timeouts, jittered backoff.",
    },
]

PROPOSED_PILOT_SLOS: list[dict[str, Any]] = [
    {
        "sli_name": "API Availability (non-5xx ratio)",
        "target_slo": ">= 99.5% (single-node pilot target; NOT 99.99% multi-region HA)",
        "measurement_basis": "RequestMetricsTracker sliding window (1,000 requests)",
    },
    {
        "sli_name": "API P95 Latency",
        "target_slo": "<= 500 ms (core CRUD) / <= 1500 ms (heavy analytics)",
        "measurement_basis": "security_observability_middleware wall-clock timer",
    },
    {
        "sli_name": "Citizen Report Submission Persistence",
        "target_slo": ">= 99.9% durable commit before HTTP 201 + idempotency key collapse",
        "measurement_basis": "Transactional commit verified before response",
    },
    {
        "sli_name": "AI Pipeline Isolation & Recovery",
        "target_slo": "0% citizen report loss when AI worker fails; stuck jobs detected > 15 min",
        "measurement_basis": "AIPipelineRun status + recover_failed_or_stuck_ai_jobs",
    },
    {
        "sli_name": "Disaster Recovery Targets (PostgreSQL)",
        "target_slo": "RPO <= 24 hours (daily dump) / RTO <= 60 minutes on managed backup",
        "measurement_basis": "verify_backup_restore.py automated drill on isolated database",
    },
]


def get_slo_status_summary() -> dict[str, Any]:
    snap = metrics_tracker.snapshot()
    avail = round(100.0 - float(snap.get("server_error_rate_pct", 0.0)), 2)
    return {
        "dependencies": DEPENDENCY_CATALOG,
        "proposed_pilot_slos": PROPOSED_PILOT_SLOS,
        "measured_runtime_window": {
            **snap,
            "observed_non_5xx_pct": avail,
            "scope_note": "In-process runtime telemetry since last backend restart — NOT long-term historical SLA proof.",
        },
    }
