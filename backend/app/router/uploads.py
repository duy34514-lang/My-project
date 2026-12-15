from fastapi import APIRouter, Depends, File, UploadFile
from app.core.deps import get_current_user
from app.models.user import User
from app.services import upload_service

router = APIRouter(prefix="/api/uploads", tags=["Uploads"])


@router.post("/post-media")
async def upload_post_media(
    files: list[UploadFile] = File(...),
    _: User = Depends(get_current_user),
):
    items = await upload_service.save_post_media_batch(files)
    return {"items": items}


@router.post("/avatar")
async def upload_avatar(
    file: UploadFile = File(...),
    _: User = Depends(get_current_user),
):
    item = await upload_service.save_avatar_image(file)
    return {"item": item}


@router.post("/proof")
async def upload_proof(
    file: UploadFile = File(...),
    _: User = Depends(get_current_user),
):
    item = await upload_service.save_proof_image(file)
    return {"item": item}


@router.post("/chat-attachment")
async def upload_chat_attachment(
    file: UploadFile = File(...),
    _: User = Depends(get_current_user),
):
    item = await upload_service.save_chat_attachment(file)
    return {"item": item}
