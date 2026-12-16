from datetime import datetime, timezone
import json
from typing import Literal
from fastapi import APIRouter, Depends, Path, Query, WebSocket, WebSocketDisconnect
from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.core.security import decode_access_token
from app.database.session import SessionLocal, get_db
from app.models.user import User
from app.repositories import chat_repo, user_repo
from app.schemas.chat import (
    ChatBoxOut,
    ChatMessageOut,
    ChatMessagesPageOut,
    OpenChatBoxRequest,
    SendMessageRequest,
    UnreadSummaryOut,
)
from app.services import chat_services
from app.services.chat_ws import chat_ws_manager

router = APIRouter(tags=["Chat"])


def _authenticate_ws_user(token: str | None) -> User | None:
    if not token:
        return None
    payload = decode_access_token(token)
    sub = payload.get("sub") if payload else None
    try:
        user_id = int(sub) if sub is not None else None
    except (TypeError, ValueError):
        return None
    if not user_id:
        return None

    db = SessionLocal()
    try:
        user = user_repo.get_by_id(db, user_id)
        if not user or not user.is_active:
            return None
        return user
    finally:
        db.close()


def _get_peer_ids_detached(user_id: int) -> list[int]:
    db = SessionLocal()
    try:
        return chat_repo.get_peer_ids(db, user_id)
    finally:
        db.close()


@router.get("/api/chat/boxes", response_model=list[ChatBoxOut])
def list_chat_boxes(
    tab: Literal["all", "unread", "jobs"] = Query(default="all"),
    q: str = Query(default="", max_length=120),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return chat_services.list_my_boxes(db, current_user, tab=tab, q=q)


@router.get("/api/chat/unread-count", response_model=UnreadSummaryOut)
def get_unread_count(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return chat_services.get_unread_summary(db, current_user)


@router.post("/api/chat/boxes", response_model=ChatBoxOut)
def open_chat_box(
    payload: OpenChatBoxRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return chat_services.open_or_get_box(db, current_user, payload)


@router.get("/api/chat/boxes/{box_id}/messages", response_model=ChatMessagesPageOut)
def list_box_messages(
    box_id: int = Path(..., gt=0),
    before_id: int | None = Query(default=None, gt=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return chat_services.get_box_messages(
        db, current_user, box_id, before_id=before_id, limit=limit
    )


@router.post("/api/chat/boxes/{box_id}/messages", response_model=ChatMessageOut)
async def send_chat_message(
    payload: SendMessageRequest,
    box_id: int = Path(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    msg_data, peer_id, sender_box, recipient_box = chat_services.send_message(
        db, current_user, box_id, payload
    )

    encoded_msg = jsonable_encoder(msg_data)
    await chat_ws_manager.send_to_user(
        current_user.id,
        {
            "type": "new_message",
            "box_id": box_id,
            "message": encoded_msg,
            "box": jsonable_encoder(sender_box),
        },
    )
    await chat_ws_manager.send_to_user(
        peer_id,
        {
            "type": "new_message",
            "box_id": box_id,
            "message": encoded_msg,
            "box": jsonable_encoder(recipient_box),
        },
    )
    return msg_data


@router.post("/api/chat/boxes/{box_id}/read")
async def mark_box_read(
    box_id: int = Path(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    peer_id, updated_count = chat_services.mark_read(db, current_user, box_id)
    if updated_count > 0:
        event_payload = {
            "type": "messages_read",
            "box_id": box_id,
            "reader_id": current_user.id,
            "read_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        }
        await chat_ws_manager.send_to_users([peer_id, current_user.id], event_payload)
    return {"box_id": box_id, "updated_count": updated_count}


@router.websocket("/ws/chat")
async def chat_websocket(websocket: WebSocket):
    await websocket.accept()
    token = websocket.query_params.get("token")
    user = _authenticate_ws_user(token)
    if user is None:
        await websocket.send_json(
            {"type": "auth_error", "code": 4401, "detail": "Unauthorized"}
        )
        await websocket.close(code=4401, reason="Unauthorized")
        return

    user_id = user.id
    chat_ws_manager.connect(user_id, websocket)

    peer_ids = _get_peer_ids_detached(user_id)
    await chat_ws_manager.send_to_users(
        peer_ids,
        {"type": "presence", "user_id": user_id, "is_online": True},
    )

    try:
        while True:
            raw_text = await websocket.receive_text()
            try:
                frame = json.loads(raw_text)
            except json.JSONDecodeError:
                await websocket.send_json(
                    {"type": "error", "detail": "Dữ liệu WebSocket phải là JSON hợp lệ"}
                )
                continue

            if not isinstance(frame, dict):
                await websocket.send_json(
                    {"type": "error", "detail": "Định dạng sự kiện không hợp lệ"}
                )
                continue

            event_type = frame.get("type")
            if event_type == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if event_type == "mark_read":
                raw_box_id = frame.get("box_id")
                if (
                    isinstance(raw_box_id, bool)
                    or not isinstance(raw_box_id, int)
                    or raw_box_id <= 0
                ):
                    await websocket.send_json(
                        {"type": "error", "detail": "box_id không hợp lệ"}
                    )
                    continue

                db = SessionLocal()
                try:
                    current = user_repo.get_by_id(db, user_id)
                    if not current or not current.is_active:
                        await websocket.send_json(
                            {"type": "auth_error", "code": 4401, "detail": "Unauthorized"}
                        )
                        await websocket.close(code=4401, reason="Unauthorized")
                        return
                    peer_id, updated_count = chat_services.mark_read(
                        db, current, raw_box_id
                    )
                except Exception as exc:
                    detail = getattr(exc, "detail", "Không thể đánh dấu đã đọc")
                    await websocket.send_json({"type": "error", "detail": detail})
                    continue
                finally:
                    db.close()

                if updated_count > 0:
                    await chat_ws_manager.send_to_users(
                        [peer_id, user_id],
                        {
                            "type": "messages_read",
                            "box_id": raw_box_id,
                            "reader_id": user_id,
                            "read_at": datetime.now(timezone.utc)
                            .isoformat()
                            .replace("+00:00", "Z"),
                        },
                    )
                continue

            await websocket.send_json(
                {"type": "error", "detail": "Loại sự kiện không được hỗ trợ"}
            )
    except WebSocketDisconnect:
        pass
    finally:
        fully_offline = chat_ws_manager.disconnect(user_id, websocket)
        if fully_offline:
            offline_peers = _get_peer_ids_detached(user_id)
            await chat_ws_manager.send_to_users(
                offline_peers,
                {"type": "presence", "user_id": user_id, "is_online": False},
            )
