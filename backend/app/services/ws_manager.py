from dataclasses import dataclass
from datetime import datetime, timezone
import uuid

from fastapi import WebSocket


@dataclass
class WSClient:
    connection_id: str
    websocket: WebSocket
    user_id: str
    role: str
    channel: str = "default"


class WebSocketManager:
    """
    Authenticated WebSocket notification hub.
    Database remains the source of truth; WS pushes typed event envelopes
    so clients deduplicate by event_id and recover missed events via REST.
    """

    def __init__(self) -> None:
        self._clients: dict[str, WSClient] = {}

    def count_user_connections(self, user_id: str) -> int:
        return sum(1 for c in self._clients.values() if c.user_id == user_id)

    async def connect(
        self,
        websocket: WebSocket,
        user_id: str,
        role: str,
        channel: str = "default",
        subprotocol: str | None = None,
    ) -> str:
        if subprotocol:
            await websocket.accept(subprotocol=subprotocol)
        else:
            await websocket.accept()
        conn_id = str(uuid.uuid4())
        self._clients[conn_id] = WSClient(
            connection_id=conn_id,
            websocket=websocket,
            user_id=user_id,
            role=role,
            channel=channel,
        )
        return conn_id

    def disconnect(self, conn_id: str) -> None:
        self._clients.pop(conn_id, None)

    def active_connections_count(self) -> int:
        return len(self._clients)

    async def broadcast_event(
        self,
        event_type: str,
        payload: dict,
        *,
        authority_only: bool = False,
        target_user_ids: set[str] | None = None,
    ) -> None:
        envelope = {
            "event_id": str(uuid.uuid4()),
            "type": event_type,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "payload": payload,
        }
        stale: list[str] = []
        for conn_id, client in list(self._clients.items()):
            is_authority = client.role in {"OPERATOR", "ADMIN", "RESPONDER"}
            if authority_only and not is_authority:
                continue
            if target_user_ids is not None and not is_authority and client.user_id not in target_user_ids:
                continue
            try:
                await client.websocket.send_json(envelope)
            except Exception:
                stale.append(conn_id)
        for conn_id in stale:
            self.disconnect(conn_id)


ws_manager = WebSocketManager()
