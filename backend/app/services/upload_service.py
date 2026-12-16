import asyncio
from datetime import datetime, timezone
import hashlib
import logging
from pathlib import Path
import re
import time
import uuid
from fastapi import HTTPException, UploadFile, status
import requests

from app.core.config import settings

logger = logging.getLogger(__name__)

UPLOAD_ROOT = Path(__file__).resolve().parents[2] / "uploads"

_CLOUD_IMAGE_VIDEO_RE = (
    r"https://res\.cloudinary\.com/[a-zA-Z0-9_-]+/(?:image|video)/upload/(?!.*\.\.)[^\s?#]+\.(?:jpg|jpeg|png|webp|mp4)"
)
_CLOUD_IMAGE_RE = (
    r"https://res\.cloudinary\.com/[a-zA-Z0-9_-]+/image/upload/(?!.*\.\.)[^\s?#]+\.(?:jpg|jpeg|png|webp)"
)
_CLOUD_CHAT_RE = (
    r"https://res\.cloudinary\.com/[a-zA-Z0-9_-]+/(?:image|raw)/upload/(?!.*\.\.)[^\s?#]+\.(?:jpg|jpeg|png|webp|pdf|txt|docx|xlsx)"
)

POST_MEDIA_PATH_RE = re.compile(
    rf"^(?:posts/\d{{4}}-\d{{2}}/[0-9a-f]{{32}}\.(?:jpg|png|webp|mp4)|{_CLOUD_IMAGE_VIDEO_RE})$"
)
AVATAR_PATH_RE = re.compile(
    rf"^(?:avatars/\d{{4}}-\d{{2}}/[0-9a-f]{{32}}\.(?:jpg|png|webp)|{_CLOUD_IMAGE_RE})$"
)
PROOF_IMAGE_PATH_RE = re.compile(
    rf"^(?:proofs/\d{{4}}-\d{{2}}/[0-9a-f]{{32}}\.(?:jpg|png|webp)|{_CLOUD_IMAGE_RE})$"
)
CHAT_MEDIA_PATH_RE = re.compile(
    rf"^(?:chat/\d{{4}}-\d{{2}}/[0-9a-f]{{32}}\.(?:jpg|png|webp|pdf|txt|docx|xlsx)|{_CLOUD_CHAT_RE})$"
)

MAX_POST_FILES = 5
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_VIDEO_BYTES = 30 * 1024 * 1024
MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024
CHUNK_SIZE = 256 * 1024

_HEIC_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1"}

IMAGE_EXT_MAP = {
    ".jpg": ("image", ".jpg", MAX_IMAGE_BYTES),
    ".jpeg": ("image", ".jpg", MAX_IMAGE_BYTES),
    ".png": ("image", ".png", MAX_IMAGE_BYTES),
    ".webp": ("image", ".webp", MAX_IMAGE_BYTES),
    ".heic": ("image", ".heic", MAX_IMAGE_BYTES),
    ".heif": ("image", ".heic", MAX_IMAGE_BYTES),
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
    if ext == ".heic":
        return len(header) >= 12 and header[4:8] == b"ftyp" and header[8:12] in _HEIC_BRANDS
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


def _sign_cloudinary_params(params: dict[str, str], api_secret: str) -> str:
    joined = "&".join(f"{k}={params[k]}" for k in sorted(params))
    return hashlib.sha1(f"{joined}{api_secret}".encode("utf-8")).hexdigest()


def _upload_bytes_to_cloudinary(
    raw_bytes: bytes,
    *,
    filename: str,
    subdir: str,
    month_dir: str,
    media_type: str,
    norm_ext: str,
) -> str:
    cloud_name = settings.CLOUDINARY_CLOUD_NAME
    api_key = settings.CLOUDINARY_API_KEY
    api_secret = settings.CLOUDINARY_API_SECRET
    if not cloud_name or not api_key or not api_secret:
        logger.error("STORAGE_MODE=cloudinary is active but Cloudinary credentials are missing")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Cấu hình lưu trữ đám mây Cloudinary chưa đầy đủ",
        )

    resource_type = (
        "video"
        if media_type == "video"
        else ("raw" if media_type == "file" else "image")
    )
    folder = f"{settings.CLOUDINARY_FOLDER}/{subdir}/{month_dir}".strip("/")
    uid_hex = uuid.uuid4().hex
    public_id = f"{uid_hex}{norm_ext}" if resource_type == "raw" else uid_hex

    sign_params: dict[str, str] = {
        "folder": folder,
        "public_id": public_id,
        "timestamp": str(int(time.time())),
    }
    if resource_type == "image" and norm_ext == ".heic":
        sign_params["format"] = "jpg"

    signature = _sign_cloudinary_params(sign_params, api_secret)
    form_data = {
        **sign_params,
        "api_key": api_key,
        "signature": signature,
    }
    upload_url = f"https://api.cloudinary.com/v1_1/{cloud_name}/{resource_type}/upload"

    try:
        res = requests.post(
            upload_url,
            data=form_data,
            files={"file": (filename, raw_bytes)},
            timeout=30,
        )
    except requests.RequestException as exc:
        logger.error("Cloudinary request error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Không thể kết nối máy chủ lưu trữ ảnh Cloudinary",
        )

    if res.status_code >= 400:
        logger.error("Cloudinary upload failed (%s): %s", res.status_code, res.text[:300])
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Tải tệp lên Cloudinary thất bại",
        )

    try:
        payload = res.json()
    except ValueError:
        logger.error("Cloudinary returned invalid JSON: %s", res.text[:200])
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Phản hồi từ Cloudinary không hợp lệ",
        )

    secure_url = str(payload.get("secure_url") or "").strip()
    if (
        not secure_url.startswith("https://res.cloudinary.com/")
        or len(secure_url) > 255
    ):
        logger.error("Unexpected Cloudinary secure_url: %s", secure_url)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Đường dẫn tệp trả về từ Cloudinary không hợp lệ",
        )
    return secure_url


async def _read_and_validate_bytes(
    upload: UploadFile,
    *,
    allowed_exts: dict | None = None,
    invalid_ext_detail: str = "Chỉ chấp nhận ảnh (.jpg, .png, .webp, .heic) hoặc video (.mp4)",
) -> tuple[str, str, str, bytes]:
    ext_map = allowed_exts or EXT_MAP
    raw_ext = Path(upload.filename or "").suffix.lower()
    if raw_ext not in ext_map:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=invalid_ext_detail,
        )

    media_type, norm_ext, max_bytes = ext_map[raw_ext]
    if norm_ext == ".heic" and settings.STORAGE_MODE != "cloudinary":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ảnh iPhone (.heic/.heif) cần bật lưu trữ Cloudinary hoặc chuyển sang .jpg/.png trước khi tải lên.",
        )

    buf = bytearray()
    header = b""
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
        if len(buf) + len(chunk) > max_bytes:
            limit_mb = max_bytes // (1024 * 1024)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Tệp vượt quá giới hạn {limit_mb} MB",
            )
        buf.extend(chunk)

    raw_bytes = bytes(buf)
    if len(raw_bytes) == 0 or not _matches_magic_bytes(norm_ext, header):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tệp rỗng hoặc không đúng định dạng cho phép",
        )
    if norm_ext == ".txt":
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
    return media_type, norm_ext, (upload.filename or f"upload{norm_ext}"), raw_bytes


async def _save_single_file(
    upload: UploadFile,
    month_dir: str,
    subdir: str = "posts",
    allowed_exts: dict | None = None,
    invalid_ext_detail: str = "Chỉ chấp nhận ảnh (.jpg, .png, .webp, .heic) hoặc video (.mp4)",
) -> dict:
    media_type, norm_ext, orig_name, raw_bytes = await _read_and_validate_bytes(
        upload,
        allowed_exts=allowed_exts,
        invalid_ext_detail=invalid_ext_detail,
    )
    total = len(raw_bytes)

    if settings.STORAGE_MODE == "cloudinary":
        secure_url = await asyncio.to_thread(
            _upload_bytes_to_cloudinary,
            raw_bytes,
            filename=orig_name,
            subdir=subdir,
            month_dir=month_dir,
            media_type=media_type,
            norm_ext=norm_ext,
        )
        return {
            "path": secure_url,
            "url": secure_url,
            "media_type": media_type,
            "size_bytes": total,
            "_abs_path": None,
        }

    target_dir = UPLOAD_ROOT / subdir / month_dir
    target_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{norm_ext}"
    dest = target_dir / filename
    try:
        dest.write_bytes(raw_bytes)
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
            abs_path = item.pop("_abs_path", None)
            if abs_path is not None:
                created_paths.append(abs_path)
            saved_items.append(item)
    except Exception:
        _cleanup_files(created_paths)
        raise

    return saved_items


async def save_avatar_image(upload: UploadFile) -> dict:
    """Validate and store a single user avatar image under avatars/YYYY-MM/ or Cloudinary."""
    month_dir = datetime.now(timezone.utc).strftime("%Y-%m")
    item = await _save_single_file(
        upload,
        month_dir,
        subdir="avatars",
        allowed_exts=IMAGE_EXT_MAP,
        invalid_ext_detail="Ảnh đại diện chỉ chấp nhận .jpg, .png, .webp hoặc .heic",
    )
    item.pop("_abs_path", None)
    return item


async def save_proof_image(upload: UploadFile) -> dict:
    """Validate and store a shift proof image under proofs/YYYY-MM/ or Cloudinary."""
    month_dir = datetime.now(timezone.utc).strftime("%Y-%m")
    item = await _save_single_file(
        upload,
        month_dir,
        subdir="proofs",
        allowed_exts=IMAGE_EXT_MAP,
        invalid_ext_detail="Ảnh bằng chứng chỉ chấp nhận .jpg, .png, .webp hoặc .heic",
    )
    item.pop("_abs_path", None)
    return item


async def save_chat_attachment(upload: UploadFile) -> dict:
    """Validate and store a chat image or document under chat/YYYY-MM/ or Cloudinary."""
    month_dir = datetime.now(timezone.utc).strftime("%Y-%m")
    item = await _save_single_file(
        upload,
        month_dir,
        subdir="chat",
        allowed_exts=CHAT_ATTACHMENT_EXT_MAP,
        invalid_ext_detail="Tệp chat chỉ chấp nhận ảnh (.jpg, .png, .webp, .heic) hoặc tài liệu (.pdf, .txt, .docx, .xlsx)",
    )
    item.pop("_abs_path", None)
    returned_path = item["path"].split("?")[0]
    norm_ext = Path(returned_path).suffix.lower() or Path(upload.filename or "").suffix.lower()
    item["original_name"] = _sanitize_original_filename(upload.filename, norm_ext)
    return item
