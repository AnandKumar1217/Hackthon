from abc import ABC, abstractmethod
import hashlib
from io import BytesIO
from pathlib import Path
import uuid

import cv2
from fastapi import HTTPException, status
import numpy as np
from PIL import Image, ImageOps

from app.core.config import get_settings
from app.security.guards import scan_upload_payload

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
    scan_upload_payload(content, mime)
    return mime


def strip_image_exif(content: bytes, mime_type: str) -> bytes:
    """
    Strip device EXIF/GPS metadata from uploaded photos before persisting to storage.
    Protects reporter privacy without breaking non-image (video/mp4) uploads.
    """
    if not mime_type.startswith("image/"):
        return content
    try:
        with Image.open(BytesIO(content)) as img:
            transposed = ImageOps.exif_transpose(img)
            fmt = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}.get(mime_type, "PNG")
            out = BytesIO()
            if fmt == "JPEG" and transposed.mode in ("RGBA", "P"):
                transposed = transposed.convert("RGB")
            transposed.save(out, format=fmt)
            return out.getvalue()
    except Exception:
        return content


def compute_evidence_sha256(content: bytes) -> str:
    """Compute SHA-256 digest of uploaded/preserved evidence for tamper detection."""
    return hashlib.sha256(content).hexdigest()


def create_privacy_blurred_copy(content: bytes, mime_type: str) -> bytes | None:
    """
    Create a separate derived anonymized preview copy (preserving original evidence untouched):
    applies OpenCV Haar frontalface blur when detected plus defensive lower-third band blur
    as best-effort privacy obfuscation for number-plates / bystander regions.
    """
    if not mime_type.startswith("image/"):
        return None
    try:
        arr = np.frombuffer(content, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img is None:
            return None
        h, w = img.shape[:2]
        cascade_path = getattr(cv2.data, "haarcascades", "") + "haarcascade_frontalface_default.xml"
        if Path(cascade_path).exists():
            face_clf = cv2.CascadeClassifier(cascade_path)
            gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            faces = face_clf.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=4, minSize=(20, 20))
            for (x, y, fw, fh) in faces:
                roi = img[y : y + fh, x : x + fw]
                img[y : y + fh, x : x + fw] = cv2.GaussianBlur(roi, (35, 35), 25)
        # Apply gentle privacy blur to small center-bottom plate band (68%..82% height, 25%..75% width)
        y1, y2 = int(h * 0.68), int(h * 0.82)
        x1, x2 = int(w * 0.25), int(w * 0.75)
        if y2 > y1 and x2 > x1:
            band = img[y1:y2, x1:x2]
            img[y1:y2, x1:x2] = cv2.GaussianBlur(band, (31, 31), 20)
        ok, enc = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
        return bytes(enc) if ok else None
    except Exception:
        return None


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
        if not target.is_relative_to(self.base_path) or not target.exists() or not target.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media asset not found.")
        return target.read_bytes()

    def delete(self, storage_key: str) -> None:
        clean = storage_key.lstrip("/").replace("..", "")
        target = (self.base_path / clean).resolve()
        if target.is_relative_to(self.base_path) and target.is_file():
            target.unlink(missing_ok=True)


class S3ObjectStoragePlaceholder(StorageBackend):
    """Future S3-compatible object storage boundary (boto3 integration in Phase 3/prod)."""

    def __init__(self, bucket: str, endpoint_url: str) -> None:
        self.bucket = bucket
        self.endpoint_url = endpoint_url

    def save(self, content: bytes, mime_type: str, folder: str = "reports") -> tuple[str, int]:
        raise NotImplementedError("S3 object storage backend is configured as a deployment boundary only.")

    def read(self, storage_key: str) -> bytes:
        raise NotImplementedError("S3 object storage backend is configured as a deployment boundary only.")

    def delete(self, storage_key: str) -> None:
        raise NotImplementedError("S3 object storage backend is configured as a deployment boundary only.")


def get_storage_backend() -> StorageBackend:
    settings = get_settings()
    if settings.STORAGE_BACKEND == "s3":
        return S3ObjectStoragePlaceholder(settings.S3_BUCKET, settings.S3_ENDPOINT_URL)
    return LocalMediaStorage(settings.LOCAL_STORAGE_DIR)


def check_storage_health() -> dict:
    settings = get_settings()
    if settings.STORAGE_BACKEND == "s3":
        return {
            "backend": "s3",
            "ready": False,
            "note": "S3 driver (boto3) is not bundled yet; configure STORAGE_BACKEND=local with persistent disk or implement S3ObjectStorage.",
        }
    base = Path(settings.LOCAL_STORAGE_DIR).resolve()
    try:
        base.mkdir(parents=True, exist_ok=True)
        probe = base / f".healthcheck-{uuid.uuid4()}"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return {"backend": "local", "ready": True}
    except OSError as exc:
        return {"backend": "local", "ready": False, "error": str(exc)}
