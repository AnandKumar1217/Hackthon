from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1 import api_router
from app.core.config import get_settings
from app.core.database import check_db_health
from app.core.logging import logger
from app.schemas import HealthResponse


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.APP_NAME,
        version="2.0.0",
        description=(
            "FLOODGUARD Phase 2 Backend API — Urban Flood Intelligence & Response Orchestration "
            "(Bengaluru). Synthetic demonstration data and advisory AI assessments are clearly marked."
        ),
        docs_url="/docs",
        redoc_url="/redoc",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request: Request, exc: HTTPException):
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail, "code": f"HTTP_{exc.status_code}"},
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

    app.include_router(api_router)
    return app


app = create_app()
