from fastapi import APIRouter

from app.api.v1 import (
    analytics,
    assignments,
    audit,
    auth,
    complaints,
    eoc,
    field_pilot,
    governance,
    government_gateway,
    incidents,
    integrations,
    intelligence,
    interoperability,
    jurisdictions,
    media,
    notifications,
    reliability,
    reports,
    routes,
    security_ops,
    simulations,
    sprint_intelligence,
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
api_router.include_router(intelligence.router)
api_router.include_router(integrations.router)
api_router.include_router(interoperability.router)
api_router.include_router(simulations.router)
api_router.include_router(eoc.router)
api_router.include_router(governance.router)
api_router.include_router(government_gateway.router)
api_router.include_router(reliability.router)
api_router.include_router(security_ops.router)
api_router.include_router(field_pilot.router)
api_router.include_router(sprint_intelligence.router)
api_router.include_router(routes.router)
api_router.include_router(websocket.router)
