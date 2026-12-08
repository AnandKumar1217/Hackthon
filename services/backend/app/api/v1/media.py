import uuid

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.core.storage import get_storage_backend
from app.models import CitizenReport, MediaAsset, User, UserRole

router = APIRouter(prefix="/media", tags=["Media Access"])


@router.get("/{media_id}")
def get_restricted_media(
    media_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Restricted raw media access: only reporter owner or authorized responders/operators/admins."""
    asset = db.get(MediaAsset, media_id)
    if not asset:
        raise HTTPException(status_code=404, detail="Media asset not found.")
    report = db.get(CitizenReport, asset.report_id)
    is_authority = current_user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    if not is_authority and (not report or report.reporter_user_id != current_user.id):
        raise HTTPException(status_code=403, detail="Not authorized to access this media asset.")

    if asset.storage_key:
        data = get_storage_backend().read(asset.storage_key)
        return Response(content=data, media_type=asset.mime_type)
    raise HTTPException(status_code=404, detail="Media payload stored inline.")
