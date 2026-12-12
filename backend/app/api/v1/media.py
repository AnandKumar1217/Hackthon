import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, get_optional_user
from app.core.security import create_signed_media_token, verify_signed_media_token
from app.core.storage import get_storage_backend
from app.models import AuditLog, CitizenReport, MediaAsset, User, UserRole

router = APIRouter(prefix="/media", tags=["Media Access"])


def _authorize_media_access(db: Session, asset: MediaAsset, user: User) -> None:
    report = db.get(CitizenReport, asset.report_id)
    is_authority = user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    if not is_authority and (not report or report.reporter_user_id != user.id):
        raise HTTPException(status_code=403, detail="Not authorized to access this media asset.")


@router.get("/{media_id}/signed-url")
def issue_signed_media_url(
    media_id: uuid.UUID,
    expires_in: int = Query(default=300, ge=30, le=3600),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Issue a short-lived HMAC-signed access path for private evidence retrieval."""
    asset = db.get(MediaAsset, media_id)
    if not asset:
        raise HTTPException(status_code=404, detail="Media asset not found.")
    _authorize_media_access(db, asset, current_user)
    sig, exp = create_signed_media_token(str(media_id), expires_in_seconds=expires_in)
    return {
        "media_id": str(media_id),
        "signed_path": f"/api/v1/media/{media_id}?sig={sig}&exp={exp}",
        "expires_at_epoch": exp,
    }


@router.get("/{media_id}")
def get_restricted_media(
    media_id: uuid.UUID,
    sig: str | None = Query(default=None),
    exp: int | None = Query(default=None),
    variant: str = Query(default="original", pattern="^(original|redacted)$"),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Restricted raw media access via authenticated JWT or valid non-expired HMAC signature."""
    asset = db.get(MediaAsset, media_id)
    if not asset:
        raise HTTPException(status_code=404, detail="Media asset not found.")

    signed_ok = bool(sig and exp is not None and verify_signed_media_token(str(media_id), sig, exp))
    access_method = "signed_url" if signed_ok else "jwt"
    if not signed_ok:
        if not current_user:
            raise HTTPException(status_code=401, detail="Authentication or valid signed token required.")
        _authorize_media_access(db, asset, current_user)

    target_key = asset.anonymized_storage_key if (variant == "redacted" and asset.anonymized_storage_key) else asset.storage_key
    if target_key:
        data = get_storage_backend().read(target_key)
        db.add(
            AuditLog(
                actor_user_id=current_user.id if current_user else None,
                actor_name=current_user.full_name if current_user else "Signed URL Holder",
                actor_role=current_user.role.value if current_user else "SIGNED_LINK",
                action="MEDIA_ACCESSED",
                target_id=str(media_id),
                details=f"Media '{variant}' retrieved via {access_method} (sha256={(asset.evidence_sha256 or 'n/a')[:12]}).",
            )
        )
        db.commit()
        return Response(
            content=data,
            media_type="image/jpeg" if (variant == "redacted" and asset.anonymized_storage_key) else asset.mime_type,
            headers={"Cache-Control": "private, max-age=120", "X-Content-Type-Options": "nosniff"},
        )
    raise HTTPException(status_code=404, detail="Media payload stored inline.")
