from fastapi import APIRouter

from app.api.v1 import (
    analytics,
    assignments,
    audit,
    auth,
    complaints,
    incidents,
    jurisdictions,
    media,
    notifications,
    reports,
    users,
    wards,
    websocket,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(reports.router)
api_router.include_router(media.router)
api_router.include_router(incidents.router)
api_router.include_router(assignments.router)
api_router.include_router(jurisdictions.router)
api_router.include_router(complaints.router)
api_router.include_router(notifications.router)
api_router.include_router(wards.router)
api_router.include_router(analytics.router)
api_router.include_router(audit.router)
api_router.include_router(websocket.router)
