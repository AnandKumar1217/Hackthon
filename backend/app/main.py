from contextlib import asynccontextmanager
from datetime import datetime, timezone
import time
import uuid

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1 import api_router
from app.core.config import get_settings
from app.core.database import check_db_health, reset_engine_cache
from app.core.logging import logger, metrics_tracker
from app.core.storage import check_storage_health
from app.schemas import HealthResponse


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    reset_engine_cache()


def create_app() -> FastAPI:
    settings = get_settings()
    env_name = settings.ENVIRONMENT.lower()
    is_prod = env_name == "production"
    is_public_tls = env_name in {"production", "demonstration"}
    app = FastAPI(
        title=settings.APP_NAME,
        version="6.0.0",
        description=(
            "FLOODGUARD Backend API — Urban Flood Intelligence, Real-World Integrations, "
            "3D Digital Twin Simulation & Operations (Bengaluru)."
        ),
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "Idempotency-Key"],
    )

    @app.middleware("http")
    async def security_observability_middleware(request: Request, call_next):
        max_body = settings.MAX_UPLOAD_BYTES + 1_048_576
        content_len = request.headers.get("content-length")
        if content_len and content_len.isdigit() and int(content_len) > max_body:
            return JSONResponse(
                status_code=413,
                content={"detail": "Request payload exceeds maximum allowed size.", "code": "PAYLOAD_TOO_LARGE"},
            )

        req_id = request.headers.get("x-request-id") or str(uuid.uuid4())
        t0 = time.perf_counter()
        response = await call_next(request)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        metrics_tracker.record(response.status_code, latency_ms)

        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "geolocation=(self), camera=(self)"
        response.headers["X-Permitted-Cross-Domain-Policies"] = "none"
        if not request.url.path.startswith(("/docs", "/redoc", "/openapi.json")):
            response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
        if request.url.path.startswith("/api/v1/") and "cache-control" not in {k.lower() for k in response.headers}:
            response.headers["Cache-Control"] = "no-store, private"
        if is_public_tls:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

        logger.info(
            f"{request.method} {request.url.path} -> {response.status_code}",
            extra={"extra_fields": {"request_id": req_id, "status_code": response.status_code, "latency_ms": latency_ms}},
        )
        return response

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request: Request, exc: HTTPException):
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail, "code": f"HTTP_{exc.status_code}"},
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_request: Request, exc: RequestValidationError):
        return JSONResponse(
            status_code=422,
            content={"detail": "Request validation failed.", "errors": exc.errors(), "code": "VALIDATION_ERROR"},
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, exc: Exception):
        logger.exception("Unhandled backend exception", extra={"extra_fields": {"error": str(exc)}})
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error.", "code": "INTERNAL_ERROR"},
        )

    @app.get("/health", response_model=HealthResponse, tags=["Health"])
    def health_check():
        db_status = check_db_health()
        return HealthResponse(
            status="ok" if db_status["connected"] else "degraded",
            service=settings.APP_NAME,
            database=db_status,
            timestamp=datetime.now(timezone.utc),
        )

    @app.get("/health/live", tags=["Health"])
    def liveness_probe():
        return {"status": "alive", "service": settings.APP_NAME, "timestamp": datetime.now(timezone.utc).isoformat()}

    @app.get("/health/ready", tags=["Health"])
    def readiness_probe():
        db_status = check_db_health()
        storage_status = check_storage_health()
        all_ready = bool(db_status.get("connected") and storage_status.get("ready"))
        subsystems = {
            "application": "healthy",
            "database": "healthy" if db_status.get("connected") else "unavailable",
            "postgis": "enabled" if db_status.get("postgis_enabled") else "fallback_haversine",
            "object_storage": "healthy" if storage_status.get("ready") else "unavailable",
            "redis_queue": "configured_external" if settings.REDIS_URL else "in_memory_fallback",
            "ai_inference": "healthy_advisory_pipeline",
            "external_integrations": (
                "open_sync_enabled_institutional_offline"
                if settings.ENABLE_EXTERNAL_LIVE_SYNC
                else "sync_disabled_offline_fallback"
            ),
        }
        body = {
            "status": "ready" if all_ready else "not_ready",
            "environment": settings.ENVIRONMENT,
            "database": db_status,
            "storage": storage_status,
            "subsystems": subsystems,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        return JSONResponse(status_code=200 if all_ready else 503, content=body)

    app.include_router(api_router)
    return app


app = create_app()
