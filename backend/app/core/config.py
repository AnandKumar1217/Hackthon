from functools import lru_cache
from typing import List

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "FLOODGUARD API"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    SEED_DEMO_ON_BOOT: bool = False

    DATABASE_URL: str = "postgresql+pg8000://postgres@127.0.0.1:5432/postgres"
    REDIS_URL: str = ""

    JWT_SECRET_KEY: str = "dev-only-ephemeral-floodguard-secret-change-in-production-32chars"
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_EXPIRE_MINUTES: int = 30
    JWT_REFRESH_EXPIRE_DAYS: int = 7

    CORS_ORIGINS: str = (
        "http://localhost:5173,http://localhost:8081,http://localhost:8082,"
        "http://127.0.0.1:5173,http://127.0.0.1:8081,http://127.0.0.1:8082"
    )

    STORAGE_BACKEND: str = "local"
    LOCAL_STORAGE_DIR: str = "./storage"
    MAX_UPLOAD_BYTES: int = 5 * 1024 * 1024  # 5 MB
    S3_BUCKET: str = ""
    S3_ENDPOINT_URL: str = ""

    RATE_LIMIT_PER_MINUTE: int = 180
    LOGIN_MAX_FAILURES: int = 5
    LOGIN_LOCKOUT_SECONDS: int = 60
    MAX_WS_CONNECTIONS_PER_USER: int = 5
    MEDIA_SIGNING_SECRET: str = ""
    WEBHOOK_SIGNING_SECRET: str = ""
    REQUIRE_PRIVILEGED_MFA: bool = False

    SEED_ADMIN_EMAIL: str = ""
    SEED_ADMIN_PASSWORD: str = ""
    SEED_ADMIN_NAME: str = "FLOODGUARD System Administrator"

    # Phase 4 external provider configuration (optional; never hardcoded secrets)
    ENABLE_EXTERNAL_LIVE_SYNC: bool = True
    OPEN_METEO_BASE_URL: str = "https://api.open-meteo.com/v1"
    OSM_OVERPASS_URL: str = "https://overpass-api.de/api/interpreter"
    CDSE_CATALOG_URL: str = "https://catalogue.dataspace.copernicus.eu/odata/v1"
    IMD_API_BASE_URL: str = "https://api.imd.gov.in/api/v1"
    IMD_API_KEY: str = ""
    IMD_JWT_TOKEN: str = ""
    KSNDMC_API_URL: str = ""
    KSNDMC_API_TOKEN: str = ""
    CDSE_CLIENT_ID: str = ""
    CDSE_CLIENT_SECRET: str = ""
    SAHAAYA_API_URL: str = ""
    SAHAAYA_API_KEY: str = ""
    GEOSPATIAL_LOCAL_DATA_DIR: str = "./data/geospatial"
    SENSOR_INGEST_TOKEN: str = ""
    OPENROUTESERVICE_API_KEY: str = ""
    OPENROUTESERVICE_BASE_URL: str = "https://api.openrouteservice.org"
    GOOGLE_MAPS_API_KEY: str = ""
    OPENWEATHER_API_KEY: str = ""
    OPENWEATHER_BASE_URL: str = "https://api.openweathermap.org/data/2.5"

    @field_validator("ENVIRONMENT")
    @classmethod
    def validate_environment(cls, v: str) -> str:
        allowed = {"development", "testing", "demonstration", "production"}
        val = (v or "").strip().lower()
        if val not in allowed:
            raise ValueError(f"ENVIRONMENT must be one of {sorted(allowed)}, got '{v}'.")
        return val

    @field_validator("DEBUG")
    @classmethod
    def validate_debug(cls, v: bool, info) -> bool:
        env = str(info.data.get("ENVIRONMENT", "development")).lower()
        if env == "production" and v:
            raise ValueError("DEBUG must be false when ENVIRONMENT=production.")
        return v

    @field_validator("SEED_DEMO_ON_BOOT")
    @classmethod
    def validate_seed_on_boot(cls, v: bool, info) -> bool:
        env = str(info.data.get("ENVIRONMENT", "development")).lower()
        if env == "production" and v:
            raise ValueError("SEED_DEMO_ON_BOOT must be false when ENVIRONMENT=production.")
        return v

    @field_validator("CORS_ORIGINS")
    @classmethod
    def validate_cors(cls, v: str, info) -> str:
        env = str(info.data.get("ENVIRONMENT", "development")).lower()
        origins = [o.strip() for o in (v or "").split(",") if o.strip()]
        if env in {"production", "demonstration"} and ("*" in origins or not origins):
            raise ValueError("Wildcard or empty CORS_ORIGINS is not permitted in demonstration/production.")
        return v

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def validate_secret(cls, v: str, info) -> str:
        env = str(info.data.get("ENVIRONMENT", "development")).lower()
        if env in {"production", "demonstration"} and (
            not v
            or "change-in-production" in v
            or "replace-with" in v
            or len(v) < 32
        ):
            raise ValueError(
                "JWT_SECRET_KEY must be >= 32 characters and non-default in demonstration/production."
            )
        return v

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
