from abc import ABC, abstractmethod
from pathlib import Path
import uuid

from fastapi import HTTPException, status

from app.core.config import get_settings

ALLOWED_MIME_SIGNATURES = {
    "image/jpeg": lambda b: b.startswith(b"\xff\xd8\xff"),
    "image/png": lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/webp": lambda b: len(b) >= 12 and b[:4] == b"RIFF" and b[8:12] == b"WEBP",
    "video/mp4": lambda b: len(b) >= 12 and b[4:8] == b"ftyp",
}

EXT_BY_MIME = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "video/mp4": ".mp4",
}


def validate_media_bytes(content: bytes, declared_mime: str) -> str:
    settings = get_settings()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty media upload.")
    if len(content) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Media exceeds maximum allowed size ({settings.MAX_UPLOAD_BYTES} bytes).",
        )
    mime = declared_mime.lower().strip()
    if mime not in ALLOWED_MIME_SIGNATURES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported media MIME type. Allowed: image/jpeg, image/png, image/webp, video/mp4.",
        )
    if not ALLOWED_MIME_SIGNATURES[mime](content):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File content signature does not match declared MIME type.",
        )
    return mime


class StorageBackend(ABC):
    @abstractmethod
    def save(self, content: bytes, mime_type: str, folder: str = "reports") -> tuple[str, int]:
        ...

    @abstractmethod
    def read(self, storage_key: str) -> bytes:
        ...


class LocalMediaStorage(StorageBackend):
    def __init__(self, base_dir: str) -> None:
        self.base_path = Path(base_dir).resolve()
        self.base_path.mkdir(parents=True, exist_ok=True)

    def save(self, content: bytes, mime_type: str, folder: str = "reports") -> tuple[str, int]:
        safe_folder = folder.replace("..", "").strip("/")
        target_dir = self.base_path / safe_folder
        target_dir.mkdir(parents=True, exist_ok=True)
        ext = EXT_BY_MIME.get(mime_type, ".bin")
        filename = f"{uuid.uuid4()}{ext}"
        full_path = target_dir / filename
        full_path.write_bytes(content)
        return f"{safe_folder}/{filename}", len(content)

    def read(self, storage_key: str) -> bytes:
        clean = storage_key.lstrip("/").replace("..", "")
        target = (self.base_path / clean).resolve()
        if not str(target).startswith(str(self.base_path)) or not target.exists():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media asset not found.")
        return target.read_bytes()


class S3ObjectStoragePlaceholder(StorageBackend):
    """Future S3-compatible object storage boundary (boto3 integration in Phase 3/prod)."""

    def __init__(self, bucket: str, endpoint_url: str) -> None:
        self.bucket = bucket
        self.endpoint_url = endpoint_url

    def save(self, content: bytes, mime_type: str, folder: str = "reports") -> tuple[str, int]:
        raise NotImplementedError("S3 object storage backend is configured as a deployment boundary only.")

    def read(self, storage_key: str) -> bytes:
        raise NotImplementedError("S3 object storage backend is configured as a deployment boundary only.")


def get_storage_backend() -> StorageBackend:
    settings = get_settings()
    if settings.STORAGE_BACKEND == "s3":
        return S3ObjectStoragePlaceholder(settings.S3_BUCKET, settings.S3_ENDPOINT_URL)
    return LocalMediaStorage(settings.LOCAL_STORAGE_DIR)
