import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { mediaUrl, apiFetch, parseApiError } from "../lib/api.js";
import "../styles/create-post-modal.css";

const MAX_FILES = 5;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
const DEFAULT_CENTER = [20.980816, 105.787294];
const DRAFT_STORAGE_KEY = "casual_job_create_post_draft_v1";

function loadPostDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Storage blocked in private context
    }
    return null;
  }
}

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"]);
const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

const PIN_ICON = L.divIcon({
  className: "pm-pin-marker",
  html: '<div class="pm-pin-dot"></div>',
  iconSize: [24, 24],
  iconAnchor: [12, 24],
});

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileExt(name) {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
}

function toDatetimeLocalValue(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildExistingMediaItems(imageUrls) {
  if (!Array.isArray(imageUrls)) return [];
  return imageUrls.map((path, idx) => {
    const name = path.split("/").pop() || `media-${idx + 1}`;
    const isVideo = path.toLowerCase().endsWith(".mp4");
    return {
      id: `existing-${idx}-${path}`,
      isExisting: true,
      existingPath: path,
      displayName: name,
      mediaType: isVideo ? "video" : "image",
      previewUrl: mediaUrl(path),
      sizeLabel: "Đã tải lên",
    };
  });
}

function validateAndBuildMedia(incomingFiles, currentCount) {
  const accepted = [];
  const errors = [];

  for (const file of incomingFiles) {
    if (currentCount + accepted.length >= MAX_FILES) {
      errors.push(`Chỉ được chọn tối đa ${MAX_FILES} tệp.`);
      break;
    }

    const ext = getFileExt(file.name || "");
    const mime = String(file.type || "").toLowerCase();
    const isHeic =
      ext === ".heic" ||
      ext === ".heif" ||
      mime === "image/heic" ||
      mime === "image/heif";
    const isImage = IMAGE_EXTS.has(ext) || ALLOWED_IMAGE_MIMES.has(mime);
    const isVideo = ext === ".mp4" || mime === "video/mp4";

    if (!isImage && !isVideo) {
      errors.push(
        `"${file.name}" không đúng định dạng (.jpg, .png, .webp, .heic, .mp4).`,
      );
      continue;
    }

    if (isImage && file.size > MAX_IMAGE_BYTES) {
      errors.push(`Ảnh "${file.name}" vượt quá 5 MB.`);
      continue;
    }

    if (isVideo && file.size > MAX_VIDEO_BYTES) {
      errors.push(`Video "${file.name}" vượt quá 30 MB.`);
      continue;
    }

    accepted.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      isExisting: false,
      isHeic,
      file,
      displayName: file.name,
      mediaType: isVideo ? "video" : "image",
      previewUrl: URL.createObjectURL(file),
      sizeLabel: formatFileSize(file.size),
    });
  }

  return { accepted, errors };
}

export default function CreatePostModal({
  user,
  initialFiles = [],
  editingPost = null,
  onClose,
  onCreated,
  onSaved,
}) {
  const isEditMode = Boolean(editingPost);
  const [storedDraft] = useState(() => (editingPost ? null : loadPostDraft()));
  const [failedAvatarUrl, setFailedAvatarUrl] = useState(null);
  const [postType, setPostType] = useState(
    editingPost?.post_type || storedDraft?.postType || "hiring",
  );
  const [title, setTitle] = useState(
    editingPost?.title ?? storedDraft?.title ?? "",
  );
  const [content, setContent] = useState(
    editingPost?.content ?? storedDraft?.content ?? "",
  );
  const [note, setNote] = useState(
    editingPost?.note ?? storedDraft?.note ?? "",
  );
  const [startTime, setStartTime] = useState(
    editingPost
      ? toDatetimeLocalValue(editingPost.start_time)
      : storedDraft?.startTime || "",
  );
  const [endTime, setEndTime] = useState(
    editingPost
      ? toDatetimeLocalValue(editingPost.end_time)
      : storedDraft?.endTime || "",
  );
  const [wageAmount, setWageAmount] = useState(
    editingPost?.wage_amount !== null && editingPost?.wage_amount !== undefined
      ? String(editingPost.wage_amount)
      : storedDraft?.wageAmount || "",
  );
  const [wageUnit, setWageUnit] = useState(
    editingPost?.wage_unit || storedDraft?.wageUnit || "shift",
  );
  const [maxWorkers, setMaxWorkers] = useState(
    editingPost?.max_workers || storedDraft?.maxWorkers || 1,
  );
  const [backupSlots, setBackupSlots] = useState(
    editingPost?.backup_slots ?? storedDraft?.backupSlots ?? 0,
  );
  const [isUrgent, setIsUrgent] = useState(
    editingPost ? Boolean(editingPost.is_urgent) : Boolean(storedDraft?.isUrgent),
  );
  const [urgentBonus, setUrgentBonus] = useState(
    editingPost?.urgent_bonus > 0
      ? String(editingPost.urgent_bonus)
      : storedDraft?.urgentBonus || "50000",
  );
  const [isGuaranteed, setIsGuaranteed] = useState(
    editingPost
      ? Boolean(editingPost.is_guaranteed)
      : Boolean(storedDraft?.isGuaranteed),
  );
  const [workAddress, setWorkAddress] = useState(
    editingPost?.work_address ?? storedDraft?.workAddress ?? "",
  );
  const [coords, setCoords] = useState(() => {
    if (
      editingPost?.lat !== null &&
      editingPost?.lat !== undefined &&
      editingPost?.lng !== null &&
      editingPost?.lng !== undefined
    ) {
      return { lat: Number(editingPost.lat), lng: Number(editingPost.lng) };
    }
    if (
      storedDraft?.coords &&
      typeof storedDraft.coords.lat === "number" &&
      typeof storedDraft.coords.lng === "number"
    ) {
      return storedDraft.coords;
    }
    return null;
  });
  const [draftNotice, setDraftNotice] = useState(
    storedDraft ? "Đã khôi phục bản nháp đã lưu trước đó." : "",
  );
  const [initialMedia] = useState(() => {
    if (editingPost) {
      return { accepted: buildExistingMediaItems(editingPost.image_urls), errors: [] };
    }
    return initialFiles && initialFiles.length > 0
      ? validateAndBuildMedia(initialFiles, 0)
      : { accepted: [], errors: [] };
  });
  const [mediaItems, setMediaItems] = useState(initialMedia.accepted);
  const [errorMsg, setErrorMsg] = useState(initialMedia.errors[0] || "");
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [failedThumbIds, setFailedThumbIds] = useState({});

  const fileInputRef = useRef(null);
  const errorBannerRef = useRef(null);
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const mediaItemsRef = useRef([]);
  const initialMapCenterRef = useRef(
    coords ? [coords.lat, coords.lng] : DEFAULT_CENTER,
  );

  useEffect(() => {
    if (errorMsg && errorBannerRef.current) {
      errorBannerRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [errorMsg]);

  useEffect(() => {
    mediaItemsRef.current = mediaItems;
  }, [mediaItems]);

  // Revoke only newly created object URLs when modal unmounts
  useEffect(() => {
    return () => {
      mediaItemsRef.current.forEach((item) => {
        if (!item.isExisting) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, []);

  // Lock body scroll & Escape to close
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, submitting]);

  // Initialize Leaflet map once inside modal
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: initialMapCenterRef.current,
      zoom: 14,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
    }).addTo(map);

    map.on("click", (e) => {
      setCoords({
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      });
    });

    mapRef.current = map;
    const timer = setTimeout(() => map.invalidateSize(), 60);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
  }, []);

  // Sync pin & seeking radius circle with coords and postType
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!coords) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      if (circleRef.current) {
        circleRef.current.remove();
        circleRef.current = null;
      }
      return;
    }

    const latLng = [coords.lat, coords.lng];
    if (!markerRef.current) {
      const marker = L.marker(latLng, { icon: PIN_ICON, draggable: true }).addTo(map);
      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        setCoords({
          lat: Number(pos.lat.toFixed(6)),
          lng: Number(pos.lng.lng.toFixed(6)),
        });
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng(latLng);
    }

    if (postType === "seeking") {
      if (!circleRef.current) {
        circleRef.current = L.circle(latLng, {
          radius: 700,
          color: "#f97316",
          weight: 1.5,
          fillColor: "#f97316",
          fillOpacity: 0.16,
        }).addTo(map);
      } else {
        circleRef.current.setLatLng(latLng);
      }
    } else if (circleRef.current) {
      circleRef.current.remove();
      circleRef.current = null;
    }
  }, [coords, postType]);

  const appendFiles = useCallback((files) => {
    setErrorMsg("");
    setMediaItems((prev) => {
      const { accepted, errors } = validateAndBuildMedia(files, prev.length);
      if (errors.length > 0) setErrorMsg(errors[0]);
      return accepted.length > 0 ? [...prev, ...accepted] : prev;
    });
  }, []);

  const handleRemoveMedia = (id) => {
    setMediaItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target && !target.isExisting) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setErrorMsg("Trình duyệt không hỗ trợ định vị GPS.");
      return;
    }
    setLocating(true);
    setErrorMsg("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        setCoords(next);
        mapRef.current?.setView([next.lat, next.lng], 15);
        setLocating(false);
      },
      () => {
        setErrorMsg("Không lấy được vị trí hiện tại. Bạn có thể bấm trực tiếp lên bản đồ.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg("");

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMsg("Vui lòng nhập tiêu đề bài đăng.");
      return;
    }

    if (startTime && endTime && new Date(endTime) <= new Date(startTime)) {
      setErrorMsg("Thời gian kết thúc phải sau thời gian bắt đầu.");
      return;
    }

    const parsedWage = wageAmount.trim() === "" ? null : Number(wageAmount);
    if (parsedWage !== null && (!Number.isFinite(parsedWage) || parsedWage < 0)) {
      setErrorMsg("Mức lương không hợp lệ.");
      return;
    }

    const parsedBonus =
      postType === "hiring" && isUrgent && urgentBonus.trim() !== ""
        ? Number(urgentBonus)
        : 0;
    if (!Number.isFinite(parsedBonus) || parsedBonus < 0) {
      setErrorMsg("Thưởng khẩn cấp không hợp lệ.");
      return;
    }

    setSubmitting(true);
    try {
      const newItems = mediaItems.filter((item) => !item.isExisting);
      let uploadedNewPaths = [];
      if (newItems.length > 0) {
        const formData = new FormData();
        newItems.forEach((item) => formData.append("files", item.file));
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 45000);
        let upRes;
        try {
          upRes = await apiFetch("/api/uploads/post-media", {
            method: "POST",
            body: formData,
            signal: controller.signal,
          });
        } catch (uploadErr) {
          if (uploadErr?.name === "AbortError") {
            throw new Error(
              "Tải ảnh/video quá lâu (hết 45 giây). Vui lòng thử ảnh nhẹ hơn hoặc kiểm tra mạng.",
              { cause: uploadErr },
            );
          }
          throw uploadErr;
        } finally {
          clearTimeout(timeoutId);
        }
        if (!upRes.ok) {
          throw new Error(await parseApiError(upRes, "Tải tệp đính kèm thất bại"));
        }
        const upData = await upRes.json();
        uploadedNewPaths = upData.items.map((item) => item.path);
      }

      let newPathIdx = 0;
      const finalImageUrls = mediaItems.map((item) =>
        item.isExisting ? item.existingPath : uploadedNewPaths[newPathIdx++],
      );

      const commonPayload = {
        title: trimmedTitle,
        content: content.trim() || null,
        note: note.trim() || null,
        image_urls: finalImageUrls.length > 0 ? finalImageUrls : null,
        start_time: startTime ? new Date(startTime).toISOString() : null,
        end_time: endTime ? new Date(endTime).toISOString() : null,
        wage_amount: parsedWage !== null ? Math.round(parsedWage) : null,
        wage_unit: parsedWage !== null ? wageUnit : null,
        max_workers: postType === "hiring" ? maxWorkers : 1,
        backup_slots: postType === "hiring" ? backupSlots : 0,
        is_urgent: isUrgent,
        urgent_bonus: postType === "hiring" && isUrgent ? Math.round(parsedBonus) : 0,
        is_guaranteed: postType === "hiring" ? isGuaranteed : false,
        work_address: workAddress.trim() || null,
        lat: coords ? coords.lat : null,
        lng: coords ? coords.lng : null,
      };

      const res = isEditMode
        ? await apiFetch(`/api/posts/${editingPost.id}`, {
            method: "PUT",
            body: JSON.stringify(commonPayload),
          })
        : await apiFetch("/api/posts", {
            method: "POST",
            body: JSON.stringify({ post_type: postType, ...commonPayload }),
          });
      if (!res.ok) {
        throw new Error(
          await parseApiError(
            res,
            isEditMode ? "Cập nhật bài đăng thất bại" : "Đăng bài thất bại",
          ),
        );
      }

      const saved = await res.json();
      if (!isEditMode) {
        try {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        } catch {
          // Storage blocked
        }
      }
      if (isEditMode) {
        (onSaved || onCreated)?.(saved);
      } else {
        (onCreated || onSaved)?.(saved);
      }
    } catch (err) {
      setErrorMsg(err.message || "Có lỗi xảy ra khi lưu bài đăng.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDraft = () => {
    setErrorMsg("");
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          postType,
          title,
          content,
          note,
          startTime,
          endTime,
          wageAmount,
          wageUnit,
          maxWorkers,
          backupSlots,
          isUrgent,
          urgentBonus,
          isGuaranteed,
          workAddress,
          coords,
        }),
      );
      setDraftNotice("Đã lưu bản nháp vào thiết bị.");
    } catch {
      setErrorMsg("Không thể lưu bản nháp (trình duyệt đang chặn bộ nhớ cục bộ).");
    }
  };

  const isHiring = postType === "hiring";

  return (
    <div
      className="post-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-post-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="post-modal-card">
        <div className="post-modal-header">
          <div className="pm-header-left">
            <button
              type="button"
              className="pm-mobile-back"
              aria-label="Quay lại"
              disabled={submitting}
              onClick={onClose}
            >
              <i className="bi bi-arrow-left"></i>
            </button>
            <h2 id="create-post-modal-title">
              {isEditMode ? "CHỈNH SỬA BÀI ĐĂNG" : "TẠO BÀI ĐĂNG MỚI"}
            </h2>
          </div>
          <button
            type="button"
            className="post-modal-close"
            aria-label="Đóng"
            disabled={submitting}
            onClick={onClose}
          >
            <i className="bi bi-x-lg"></i>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="post-modal-body">
          {draftNotice && !isEditMode && (
            <div className="pm-draft-banner" role="status">
              <span>
                <i className="bi bi-file-earmark-check"></i> {draftNotice}
              </span>
              <button
                type="button"
                onClick={() => {
                  setDraftNotice("");
                  try {
                    localStorage.removeItem(DRAFT_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                }}
              >
                Xóa nháp
              </button>
            </div>
          )}
          <div className="post-modal-author">
            <div className="avatar">
              {user?.avatar_url && failedAvatarUrl !== user.avatar_url && (
                <img
                  className="nav-avatar-img"
                  src={mediaUrl(user.avatar_url)}
                  alt={user?.username || "Avatar"}
                  onError={() => setFailedAvatarUrl(user.avatar_url)}
                />
              )}
            </div>
            <div>
              <div className="post-modal-author-name">
                {user?.username || "Người dùng"}
              </div>
              <div className="post-modal-author-sub">
                {isHiring
                  ? "Nhà tuyển dụng / Người thuê"
                  : "Người tìm việc / Ứng viên"}
              </div>
            </div>
          </div>

          <div className="post-type-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={isHiring}
              className={`post-type-tab ${isHiring ? "active" : ""}`}
              disabled={submitting || isEditMode}
              title={isEditMode ? "Không thể đổi loại bài khi chỉnh sửa" : undefined}
              onClick={() => setPostType("hiring")}
            >
              <i className="bi bi-briefcase-fill"></i>
              <span>Tuyển người làm (Hiring)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isHiring}
              className={`post-type-tab ${!isHiring ? "active" : ""}`}
              disabled={submitting || isEditMode}
              title={isEditMode ? "Không thể đổi loại bài khi chỉnh sửa" : undefined}
              onClick={() => setPostType("seeking")}
            >
              <i className="bi bi-person-badge-fill"></i>
              <span>Tìm việc làm (Seeking)</span>
            </button>
          </div>

          {errorMsg && (
            <div ref={errorBannerRef} className="post-modal-alert" role="alert">
              {errorMsg}
            </div>
          )}

          <div className="post-modal-grid">
            {/* Cột trái: thông tin bài đăng */}
            <div className="post-col-left">
              <div className="pm-field">
                <label className="pm-label">Tiêu đề bài đăng (title)</label>
                <input
                  type="text"
                  className="pm-input"
                  maxLength={200}
                  placeholder={
                    isHiring
                      ? "VD: [Tuyển gấp] 2 Nhân viên phục vụ quán cà phê ca sáng - Hà Đông"
                      : "VD: [Tìm việc] Phụ quán cà phê hoặc chạy bàn ca sáng - Hà Đông"
                  }
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="pm-field">
                <label className="pm-label">
                  {isHiring
                    ? "Nội dung chi tiết (content)"
                    : "Giới thiệu bản thân & kinh nghiệm (content)"}
                </label>
                <textarea
                  className="pm-textarea"
                  placeholder={
                    isHiring
                      ? "Mô tả công việc, yêu cầu cụ thể..."
                      : "Giới thiệu kinh nghiệm, kỹ năng, phương tiện di chuyển..."
                  }
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="pm-field">
                <label className="pm-label">Ghi chú thêm (note)</label>
                <input
                  type="text"
                  className="pm-input"
                  placeholder={
                    isHiring
                      ? "VD: Yêu cầu đi làm đúng giờ, mặc trang phục gọn gàng..."
                      : "VD: Ưu tiên việc làm trong ngày trả lương luôn..."
                  }
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="pm-row-2">
                <div className="pm-field">
                  <label className="pm-label">
                    {isHiring
                      ? "Thời gian bắt đầu (start_time)"
                      : "Thời gian rảnh từ (start_time)"}
                  </label>
                  <input
                    type="datetime-local"
                    className="pm-input"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    disabled={submitting}
                  />
                </div>
                <div className="pm-field">
                  <label className="pm-label">
                    {isHiring
                      ? "Thời gian kết thúc (end_time)"
                      : "Đến (end_time)"}
                  </label>
                  <input
                    type="datetime-local"
                    className="pm-input"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              </div>

              <div className="pm-row-2">
                <div className="pm-field">
                  <label className="pm-label">
                    {isHiring
                      ? "Mức lương (wage_amount)"
                      : "Mức lương mong muốn (wage_amount)"}
                  </label>
                  <div className="pm-currency-wrap">
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      placeholder="150000"
                      value={wageAmount}
                      onChange={(e) => setWageAmount(e.target.value)}
                      disabled={submitting}
                    />
                    <span className="pm-currency-suffix">đ</span>
                  </div>
                </div>
                <div className="pm-field">
                  <label className="pm-label">Đơn vị (wage_unit)</label>
                  <div className="pm-unit-toggle">
                    <button
                      type="button"
                      className={`pm-unit-btn ${wageUnit === "shift" ? "active" : ""}`}
                      disabled={submitting}
                      onClick={() => setWageUnit("shift")}
                    >
                      đ/Ca (Shift)
                    </button>
                    <button
                      type="button"
                      className={`pm-unit-btn ${wageUnit === "hour" ? "active" : ""}`}
                      disabled={submitting}
                      onClick={() => setWageUnit("hour")}
                    >
                      đ/Giờ (Hour)
                    </button>
                  </div>
                </div>
              </div>

              {isHiring ? (
                <>
                  <div className="pm-row-2">
                    <div className="pm-field">
                      <label className="pm-label">
                        Số lượng tuyển (max_workers)
                      </label>
                      <div className="pm-stepper">
                        <button
                          type="button"
                          disabled={submitting || maxWorkers <= 1}
                          onClick={() => setMaxWorkers((v) => Math.max(1, v - 1))}
                        >
                          -
                        </button>
                        <span className="pm-stepper-val">{maxWorkers}</span>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => setMaxWorkers((v) => v + 1)}
                        >
                          +
                        </button>
                        <span className="pm-stepper-unit">người</span>
                      </div>
                    </div>

                    <div className="pm-field">
                      <label className="pm-label">
                        Suất dự phòng (backup_slots)
                      </label>
                      <div className="pm-stepper">
                        <button
                          type="button"
                          disabled={submitting || backupSlots <= 0}
                          onClick={() => setBackupSlots((v) => Math.max(0, v - 1))}
                        >
                          -
                        </button>
                        <span className="pm-stepper-val">{backupSlots}</span>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => setBackupSlots((v) => v + 1)}
                        >
                          +
                        </button>
                        <span className="pm-stepper-unit">người</span>
                      </div>
                    </div>
                  </div>

                  <div className="pm-row-2">
                    <div className="pm-switch-box">
                      <div className="pm-switch-row">
                        <span className="pm-switch-label">
                          🔥 Tuyển khẩn cấp (is_urgent)
                        </span>
                        <label className="pm-switch">
                          <input
                            type="checkbox"
                            checked={isUrgent}
                            onChange={(e) => setIsUrgent(e.target.checked)}
                            disabled={submitting}
                          />
                          <span className="pm-switch-slider orange"></span>
                        </label>
                      </div>
                      {isUrgent && (
                        <div className="pm-bonus-inline">
                          <span>Thưởng (urgent_bonus): +</span>
                          <input
                            type="number"
                            min={0}
                            step={5000}
                            value={urgentBonus}
                            onChange={(e) => setUrgentBonus(e.target.value)}
                            disabled={submitting}
                          />
                          <span>đ</span>
                        </div>
                      )}
                    </div>

                    <div className="pm-switch-box">
                      <div className="pm-switch-row">
                        <span className="pm-switch-label">
                          🛡️ Bảo lãnh thanh toán (is_guaranteed)
                        </span>
                        <label className="pm-switch">
                          <input
                            type="checkbox"
                            checked={isGuaranteed}
                            onChange={(e) => setIsGuaranteed(e.target.checked)}
                            disabled={submitting}
                          />
                          <span className="pm-switch-slider green"></span>
                        </label>
                      </div>
                      {isGuaranteed && (
                        <span className="pm-green-pill">Đã ký quỹ bảo lãnh</span>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="pm-switch-box">
                  <div className="pm-switch-row">
                    <span className="pm-switch-label">
                      🔥 Cần tìm việc ngay hôm nay (is_urgent)
                    </span>
                    <label className="pm-switch">
                      <input
                        type="checkbox"
                        checked={isUrgent}
                        onChange={(e) => setIsUrgent(e.target.checked)}
                        disabled={submitting}
                      />
                      <span className="pm-switch-slider orange"></span>
                    </label>
                  </div>
                  {isUrgent && (
                    <span className="pm-green-pill">
                      Sẵn sàng nhận việc gần bạn
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Cột phải: Media & Bản đồ */}
            <div className="post-col-right">
              <div className="pm-field">
                <label className="pm-label">
                  {isHiring
                    ? "Ảnh & Video đính kèm (image_urls)"
                    : "Ảnh & Video giới thiệu (image_urls)"}
                </label>

                {mediaItems.length > 0 && (
                  <div className="pm-media-grid">
                    {mediaItems.map((item) => (
                      <div key={item.id} className="pm-media-item">
                        <div className="pm-media-thumb">
                          {item.mediaType === "video" ? (
                            <>
                              <video src={item.previewUrl} muted />
                              <div className="pm-media-play">
                                <i className="bi bi-play-fill"></i>
                              </div>
                            </>
                          ) : failedThumbIds[item.id] ? (
                            <div
                              style={{
                                width: "100%",
                                height: "100%",
                                display: "flex",
                                flexDirection: "column",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: "4px",
                                background: "#f1f5f9",
                                color: "#475569",
                                fontSize: "11px",
                                fontWeight: 700,
                                textAlign: "center",
                                padding: "6px",
                              }}
                            >
                              <i className="bi bi-file-earmark-image" style={{ fontSize: "20px", color: "#f97316" }}></i>
                              <span>{item.isHeic ? "Ảnh iPhone (HEIC)" : "Ảnh đã chọn"}</span>
                            </div>
                          ) : (
                            <img
                              src={item.previewUrl}
                              alt={item.displayName}
                              onError={() =>
                                setFailedThumbIds((prev) => ({ ...prev, [item.id]: true }))
                              }
                            />
                          )}
                          <button
                            type="button"
                            className="pm-media-remove"
                            aria-label="Xóa tệp"
                            disabled={submitting}
                            onClick={() => handleRemoveMedia(item.id)}
                          >
                            <i className="bi bi-x"></i>
                          </button>
                        </div>
                        <div className="pm-media-meta">
                          <div style={{ minWidth: 0 }}>
                            <div className="pm-media-name" title={item.displayName}>
                              {item.displayName}
                            </div>
                            <div className="pm-media-size">{item.sizeLabel}</div>
                          </div>
                          <i className="bi bi-check-circle-fill pm-media-ok"></i>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {mediaItems.length < MAX_FILES && (
                  <div
                    className="pm-dropzone"
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const dropped = Array.from(e.dataTransfer.files || []);
                      if (dropped.length > 0) appendFiles(dropped);
                    }}
                  >
                    <div className="pm-dropzone-icons">
                      <i className="bi bi-camera"></i>
                      <i className="bi bi-camera-video"></i>
                    </div>
                    <div className="pm-dropzone-title">
                      {isHiring
                        ? "+ Thêm ảnh / video"
                        : "+ Thêm ảnh / video hồ sơ"}
                    </div>
                    <div className="pm-dropzone-sub">
                      (Tối đa {MAX_FILES} tệp • Ảnh ≤ 5 MB, MP4 ≤ 30 MB)
                    </div>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,video/mp4"
                  multiple
                  hidden
                  onChange={(e) => {
                    const selected = Array.from(e.target.files || []);
                    e.target.value = "";
                    if (selected.length > 0) appendFiles(selected);
                  }}
                />
              </div>

              <div className="pm-field">
                <label className="pm-label">
                  {isHiring
                    ? "Địa điểm làm việc (work_address)"
                    : "Khu vực mong muốn làm việc (work_address)"}
                </label>
                <input
                  type="text"
                  className="pm-input"
                  maxLength={255}
                  placeholder={
                    isHiring
                      ? "VD: Số 12 Ngõ 84 Trần Thái Tông, Cầu Giấy, Hà Nội"
                      : "VD: Quận Hà Đông, Hà Nội"
                  }
                  value={workAddress}
                  onChange={(e) => setWorkAddress(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="pm-map-card">
                <div className="pm-map-wrap">
                  <div ref={mapContainerRef} className="pm-map-canvas" />
                  <button
                    type="button"
                    className="pm-gps-btn"
                    disabled={submitting || locating}
                    onClick={handleLocateMe}
                  >
                    <i className="bi bi-geo-alt-fill"></i>
                    <span>
                      {locating ? "Đang định vị..." : "Ghim vị trí hiện tại"}
                    </span>
                  </button>

                  <div className="pm-zoom-controls">
                    <button
                      type="button"
                      aria-label="Phóng to"
                      onClick={() => mapRef.current?.zoomIn()}
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label="Thu nhỏ"
                      onClick={() => mapRef.current?.zoomOut()}
                    >
                      -
                    </button>
                  </div>
                </div>

                <div className="pm-coords-bar">
                  {coords
                    ? `Tọa độ: Lat ${coords.lat.toFixed(6)} | Lng ${coords.lng.toFixed(6)}`
                    : "Chưa ghim tọa độ — bấm lên bản đồ hoặc nút Ghim vị trí hiện tại"}
                </div>
              </div>
            </div>
          </div>

          <div className="post-modal-footer">
            <div className="pm-status-wrap">
              <span>Trạng thái:</span>
              <span className="pm-status-pill">
                <span className="pm-status-dot"></span>
                <span>
                  {isHiring ? "Mở tuyển (open)" : "Đang tìm việc (open)"}
                </span>
              </span>
            </div>

            <div className="pm-footer-actions">
              {!isEditMode && (
                <button
                  type="button"
                  className="pm-btn-draft"
                  disabled={submitting}
                  onClick={handleSaveDraft}
                >
                  Lưu nháp
                </button>
              )}
              <button
                type="button"
                className="pm-btn-cancel"
                disabled={submitting}
                onClick={onClose}
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                className="pm-btn-submit"
                disabled={submitting}
              >
                {submitting
                  ? isEditMode
                    ? "ĐANG LƯU..."
                    : "ĐANG ĐĂNG..."
                  : isEditMode
                    ? "LƯU THAY ĐỔI"
                    : isHiring
                      ? "ĐĂNG BÀI NGAY"
                      : "ĐĂNG TIN TÌM VIỆC"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
