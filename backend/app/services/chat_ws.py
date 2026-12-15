import logging
from fastapi import WebSocket

logger = logging.getLogger(__name__)


class ChatConnectionManager:
    """In-memory WebSocket connection registry keyed by user_id."""

    def __init__(self) -> None:
        self._connections: dict[int, set[WebSocket]] = {}

    def connect(self, user_id: int, websocket: WebSocket) -> None:
        self._connections.setdefault(user_id, set()).add(websocket)

    def disconnect(self, user_id: int, websocket: WebSocket) -> bool:
        """Remove a socket; return True if the user now has zero active connections."""
        sockets = self._connections.get(user_id)
        if not sockets:
            return True
        sockets.discard(websocket)
        if not sockets:
            self._connections.pop(user_id, None)
            return True
        return False

    def is_online(self, user_id: int) -> bool:
        return bool(self._connections.get(user_id))

    async def send_to_user(self, user_id: int, payload: dict) -> None:
        sockets = list(self._connections.get(user_id, ()))
        if not sockets:
            return
        dead: list[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception as exc:
                logger.debug("WebSocket send failed for user %s: %s", user_id, exc)
                dead.append(ws)
        for ws in dead:
            self.disconnect(user_id, ws)

    async def send_to_users(self, user_ids: list[int] | set[int], payload: dict) -> None:
        for uid in set(user_ids):
            await self.send_to_user(uid, payload)

    async def close_user_connections(
        self, user_id: int, code: int = 4403, reason: str = "Account disabled"
    ) -> None:
        sockets = list(self._connections.get(user_id, ()))
        for ws in sockets:
            try:
                await ws.close(code=code, reason=reason)
            except Exception as exc:
                logger.debug("WebSocket close failed for user %s: %s", user_id, exc)
            finally:
                self.disconnect(user_id, ws)


chat_ws_manager = ChatConnectionManager()
