import uuid

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status
import jwt

from app.core.database import get_session_factory
from app.core.security import decode_access_token
from app.models import User
from app.services.ws_manager import ws_manager

router = APIRouter(tags=["WebSockets"])


@router.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    token: str | None = Query(default=None),
):
    if not token:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    try:
        payload = decode_access_token(token)
        user_id = uuid.UUID(str(payload["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    SessionFactory = get_session_factory()
    with SessionFactory() as db:
        user = db.get(User, user_id)
        if not user or not user.is_active:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        user_role = user.role.value

    conn_id = await ws_manager.connect(websocket, str(user_id), user_role)
    await websocket.send_json(
        {
            "event_id": str(uuid.uuid4()),
            "type": "connection.established",
            "payload": {"user_id": str(user_id), "role": user_role},
        }
    )
    try:
        while True:
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        ws_manager.disconnect(conn_id)
    except Exception:
        ws_manager.disconnect(conn_id)
