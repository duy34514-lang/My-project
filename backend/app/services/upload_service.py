from datetime import datetime, timezone
from pathlib import Path
import re
import uuid
from fastapi import HTTPException, UploadFile, status

UPLOAD_ROOT = Path(__file__).resolve().parents[2] / "uploads"
POST_MEDIA_PATH_RE = re.compile(r"^posts/\d{4}-\d{2}/[0-9a-f]{32}\.(jpg|png|webp|mp4)$")
AVATAR_PATH_RE = re.compile(r"^avatars/\d{4}-\d{2}/[0-9a-f]{32}\.(jpg|png|webp)$")
PROOF_IMAGE_PATH_RE = re.compile(r"^proofs/\d{4}-\d{2}/[0-9a-f]{32}\.(jpg|png|webp)$")
CHAT_MEDIA_PATH_RE = re.compile(
    r"^chat/\d{4}-\d{2}/[0-9a-f]{32}\.(jpg|png|webp|pdf|txt|docx|xlsx)$"
)

MAX_POST_FILES = 5
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_VIDEO_BYTES = 30 * 1024 * 1024
MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024
CHUNK_SIZE = 256 * 1024

IMAGE_EXT_MAP = {
    ".jpg": ("image", ".jpg", MAX_IMAGE_BYTES),
    ".jpeg": ("image", ".jpg", MAX_IMAGE_BYTES),
    ".png": ("image", ".png", MAX_IMAGE_BYTES),
    ".webp": ("image", ".webp", MAX_IMAGE_BYTES),
}

EXT_MAP = {
    **IMAGE_EXT_MAP,
    ".mp4": ("video", ".mp4", MAX_VIDEO_BYTES),
}

CHAT_ATTACHMENT_EXT_MAP = {
    **IMAGE_EXT_MAP,
    ".pdf": ("file", ".pdf", MAX_CHAT_FILE_BYTES),
    ".txt": ("file", ".txt", MAX_CHAT_FILE_BYTES),
    ".docx": ("file", ".docx", MAX_CHAT_FILE_BYTES),
    ".xlsx": ("file", ".xlsx", MAX_CHAT_FILE_BYTES),
}


def _matches_magic_bytes(ext: str, header: bytes) -> bool:
    if ext == ".jpg":
        return header.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return header.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".webp":
        return len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP"
    if ext == ".mp4":
        return len(header) >= 12 and header[4:8] == b"ftyp"
    if ext == ".pdf":
        return header.startswith(b"%PDF-")
    if ext in {".docx", ".xlsx"}:
        return header.startswith(b"PK\x03\x04")
    if ext == ".txt":
        return len(header) > 0 and b"\x00" not in header
    return False


def _sanitize_original_filename(raw_name: str | None, fallback_ext: str) -> str:
    base = Path((raw_name or "").replace("\\", "/")).name
    cleaned = re.sub(r"[\x00-\x1f\x7f]+", "", base).strip()
    if not cleaned:
        return f"tep-dinh-kem{fallback_ext}"
    if len(cleaned) > 180:
        stem = Path(cleaned).stem[:160]
        ext = Path(cleaned).suffix[:16]
        return f"{stem}{ext}"
    return cleaned


def _cleanup_files(paths: list[Path]) -> None:
    for path in paths:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass


async def _save_single_file(
    upload: UploadFile,
    month_dir: str,
    subdir: str = "posts",
    allowed_exts: dict | None = None,
    invalid_ext_detail: str = "Chỉ chấp nhận ảnh (.jpg, .png, .webp) hoặc video (.mp4)",
) -> dict:
    ext_map = allowed_exts or EXT_MAP
    raw_ext = Path(upload.filename or "").suffix.lower()
    if raw_ext not in ext_map:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=invalid_ext_detail,
        )

    media_type, norm_ext, max_bytes = ext_map[raw_ext]
    target_dir = UPLOAD_ROOT / subdir / month_dir
    target_dir.mkdir(parents=True, exist_ok=True)

    filename = f"{uuid.uuid4().hex}{norm_ext}"
    dest = target_dir / filename
    total = 0
    header = b""

    try:
        with dest.open("wb") as out:
            while True:
                chunk = await upload.read(CHUNK_SIZE)
                if not chunk:
                    break
                if len(header) < 16:
                    header += chunk[: 16 - len(header)]
                    if len(header) >= 12 and not _matches_magic_bytes(norm_ext, header):
                        raise HTTPException(
                            status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Nội dung tệp không đúng định dạng cho phép",
                        )
                total += len(chunk)
                if total > max_bytes:
                    limit_mb = max_bytes // (1024 * 1024)
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Tệp vượt quá giới hạn {limit_mb} MB",
                    )
                out.write(chunk)

        if total == 0 or not _matches_magic_bytes(norm_ext, header):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tệp rỗng hoặc không đúng định dạng cho phép",
            )
        if norm_ext == ".txt":
            raw_bytes = dest.read_bytes()
            if b"\x00" in raw_bytes:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Nội dung tệp .txt không hợp lệ",
                )
            try:
                raw_bytes.decode("utf-8")
            except UnicodeDecodeError:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Tệp .txt phải sử dụng bảng mã UTF-8 hợp lệ",
                )
    except Exception:
        dest.unlink(missing_ok=True)
        raise

    rel_path = f"{subdir}/{month_dir}/{filename}"
    return {
        "path": rel_path,
        "url": f"/uploads/{rel_path}",
        "media_type": media_type,
        "size_bytes": total,
        "_abs_path": dest,
    }


async def save_post_media_batch(files: list[UploadFile]) -> list[dict]:
    if not files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vui lòng chọn ít nhất 1 tệp",
        )
    if len(files) > MAX_POST_FILES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Chỉ được tải lên tối đa {MAX_POST_FILES} tệp",
        )

    month_dir = datetime.now(timezone.utc).strftime("%Y-%m")
    saved_items: list[dict] = []
    created_paths: list[Path] = []

    try:
        for upload in files:
            item = await _save_single_file(upload, month_dir)
            created_paths.append(item.pop("_abs_path"))
            saved_items.append(item)
    except Exception:
        _cleanup_files(created_paths)
        raise

    return saved_items


async def save_avatar_image(upload: UploadFile) -> dict:
    """Validate and store a single user avatar image under uploads/avatars/YYYY-MM/."""
    month_dir = datetime.now(timezone.utc).strftime("%Y-%m")
    item = await _save_single_file(
        upload,
        month_dir,
        subdir="avatars",
        allowed_exts=IMAGE_EXT_MAP,
        invalid_ext_detail="Ảnh đại diện chỉ chấp nhận .jpg, .png hoặc .webp",
    )
    item.pop("_abs_path", None)
    return item


async def save_proof_image(upload: UploadFile) -> dict:
    """Validate and store a shift proof image under uploads/proofs/YYYY-MM/."""
    month_dir = datetime.now(timezone.utc).strftime("%Y-%m")
    item = await _save_single_file(
        upload,
        month_dir,
        subdir="proofs",
        allowed_exts=IMAGE_EXT_MAP,
        invalid_ext_detail="Ảnh bằng chứng chỉ chấp nhận .jpg, .png hoặc .webp",
    )
    item.pop("_abs_path", None)
    return item


async def save_chat_attachment(upload: UploadFile) -> dict:
    """Validate and store a chat image or document under uploads/chat/YYYY-MM/."""
    month_dir = datetime.now(timezone.utc).strftime("%Y-%m")
    item = await _save_single_file(
        upload,
        month_dir,
        subdir="chat",
        allowed_exts=CHAT_ATTACHMENT_EXT_MAP,
        invalid_ext_detail="Tệp chat chỉ chấp nhận ảnh (.jpg, .png, .webp) hoặc tài liệu (.pdf, .txt, .docx, .xlsx)",
    )
    item.pop("_abs_path", None)
    norm_ext = Path(item["path"]).suffix.lower()
    item["original_name"] = _sanitize_original_filename(upload.filename, norm_ext)
    return item
