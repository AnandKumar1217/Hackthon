import uuid

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status
import jwt

from app.core.config import get_settings
from app.core.database import get_session_factory
from app.core.security import decode_access_token
from app.models import User
from app.security.monitoring import record_security_event
from app.services.ws_manager import ws_manager

router = APIRouter(tags=["WebSockets"])
_AUTHORITY_ROLES = {"RESPONDER", "OPERATOR", "ADMIN"}
_ALLOWED_CHANNELS = {"default", "citizen", "public", "authority"}


def _extract_ws_token(websocket: WebSocket, query_token: str | None) -> tuple[str | None, str | None]:
    """
    Accept JWT from Authorization Bearer header, Sec-WebSocket-Protocol ('bearer.<jwt>'),
    or fallback ?token= query parameter. Returns (token, accepted_subprotocol).
    """
    auth_header = websocket.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        tok = auth_header[7:].strip()
        if tok:
            return tok, None

    proto_header = websocket.headers.get("sec-websocket-protocol", "")
    for part in [p.strip() for p in proto_header.split(",") if p.strip()]:
        if part.startswith("bearer."):
            return part[7:].strip(), part

    return query_token, None


@router.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    token: str | None = Query(default=None),
    channel: str = Query(default="default"),
):
    resolved_token, accepted_subproto = _extract_ws_token(websocket, token)
    if not resolved_token:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    norm_channel = (channel or "default").strip().lower()
    if norm_channel not in _ALLOWED_CHANNELS:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    try:
        payload = decode_access_token(resolved_token)
        user_id = uuid.UUID(str(payload["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    settings = get_settings()
    SessionFactory = get_session_factory()
    with SessionFactory() as db:
        user = db.get(User, user_id)
        if not user or not user.is_active:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        user_role = user.role.value

        # Channel-level Zero-Trust authorization: citizens cannot subscribe to authority channel
        if norm_channel == "authority" and user_role not in _AUTHORITY_ROLES:
            record_security_event(
                db,
                action="WS_CHANNEL_DENIED",
                resource="/api/v1/ws?channel=authority",
                result="CLOSED_1008",
                risk_category="WS_AUTHORIZATION",
                summary="Citizen attempted unauthorized subscription to authority WS channel.",
                actor=user,
            )
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

        # Per-user concurrent WebSocket cap prevents slow-loris / socket exhaustion
        if ws_manager.count_user_connections(str(user_id)) >= settings.MAX_WS_CONNECTIONS_PER_USER:
            record_security_event(
                db,
                action="WS_CONNECTION_LIMIT",
                resource="/api/v1/ws",
                result="CLOSED_1008",
                risk_category="DOS_PROTECTION",
                summary=f"Exceeded max WS connections ({settings.MAX_WS_CONNECTIONS_PER_USER}) per user.",
                actor=user,
            )
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

    conn_id = await ws_manager.connect(
        websocket,
        str(user_id),
        user_role,
        channel=norm_channel,
        subprotocol=accepted_subproto,
    )
    await websocket.send_json(
        {
            "event_id": str(uuid.uuid4()),
            "type": "connection.established",
            "payload": {"user_id": str(user_id), "role": user_role, "channel": norm_channel},
        }
    )
    try:
        while True:
            msg = await websocket.receive_text()
            if len(msg.encode("utf-8")) > 4096:
                await websocket.close(code=status.WS_1009_MESSAGE_TOO_BIG)
                break
            if msg.strip().lower() == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        ws_manager.disconnect(conn_id)
    except Exception:
        ws_manager.disconnect(conn_id)
