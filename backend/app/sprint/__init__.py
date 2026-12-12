"""
Post-Release Improvement Sprint Domain Services:
- EvidenceAuthenticityService
- ReferenceObjectSeverityService
- CrowdCorroborationService
- IExternalReportingChannel / WhatsAppCloudChannelAdapter / TelegramBotChannelAdapter
- SafeRouteRecommendationService, RainfallRiskContextService, RoadLocationResolutionService
"""
from app.sprint.crowd_corroboration import CrowdCorroborationService, crowd_corroboration_service
from app.sprint.evidence_authenticity import EvidenceAuthenticityService, evidence_authenticity_service
from app.sprint.messaging_channels import (
    IExternalReportingChannel,
    TelegramBotChannelAdapter,
    WhatsAppCloudChannelAdapter,
    telegram_adapter,
    whatsapp_adapter,
)
from app.sprint.route_and_rainfall import (
    RainfallRiskContextService,
    RoadLocationResolutionService,
    SCIENTIFIC_DATASET_VALIDATION_FRAMEWORK,
    SafeRouteRecommendationService,
    rainfall_risk_service,
    road_resolution_service,
    safe_route_service,
)
from app.sprint.visual_severity import ReferenceObjectSeverityService, visual_severity_service

__all__ = [
    "EvidenceAuthenticityService",
    "evidence_authenticity_service",
    "ReferenceObjectSeverityService",
    "visual_severity_service",
    "CrowdCorroborationService",
    "crowd_corroboration_service",
    "IExternalReportingChannel",
    "WhatsAppCloudChannelAdapter",
    "TelegramBotChannelAdapter",
    "whatsapp_adapter",
    "telegram_adapter",
    "SafeRouteRecommendationService",
    "safe_route_service",
    "RainfallRiskContextService",
    "rainfall_risk_service",
    "RoadLocationResolutionService",
    "road_resolution_service",
    "SCIENTIFIC_DATASET_VALIDATION_FRAMEWORK",
]
