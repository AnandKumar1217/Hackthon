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

    DATABASE_URL: str = "postgresql+pg8000://postgres@127.0.0.1:5432/postgres"
    REDIS_URL: str = ""

    JWT_SECRET_KEY: str = "dev-only-ephemeral-floodguard-secret-change-in-production-32chars"
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_EXPIRE_MINUTES: int = 30
    JWT_REFRESH_EXPIRE_DAYS: int = 7

    CORS_ORIGINS: str = (
        "http://localhost:5173,http://localhost:8082,"
        "http://127.0.0.1:5173,http://127.0.0.1:8082"
    )

    STORAGE_BACKEND: str = "local"
    LOCAL_STORAGE_DIR: str = "./storage"
    MAX_UPLOAD_BYTES: int = 5 * 1024 * 1024  # 5 MB
    S3_BUCKET: str = ""
    S3_ENDPOINT_URL: str = ""

    RATE_LIMIT_PER_MINUTE: int = 180

    SEED_ADMIN_EMAIL: str = ""
    SEED_ADMIN_PASSWORD: str = ""
    SEED_ADMIN_NAME: str = "FLOODGUARD System Administrator"

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def validate_secret(cls, v: str, info) -> str:
        env = info.data.get("ENVIRONMENT", "development")
        if env == "production" and (not v or "change-in-production" in v or len(v) < 32):
            raise ValueError("JWT_SECRET_KEY must be >= 32 characters and non-default in production.")
        return v

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
