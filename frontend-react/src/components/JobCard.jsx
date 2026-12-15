import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch, apiUrl, parseApiError } from "../lib/api.js";
import "../styles/job-card.css";

const REPLIES_PAGE_SIZE = 3;

function isVideoPath(path) {
  return typeof path === "string" && path.toLowerCase().endsWith(".mp4");
}

function formatRelativeTime(iso) {
  if (!iso) return "";
  const created = new Date(iso);
  if (Number.isNaN(created.getTime())) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - created.getTime()) / 1000));
  if (diffSec < 60) return "Vừa xong";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} ngày trước`;
  return created.toLocaleDateString("vi-VN");
}

function formatClock(date) {
  return date.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatWorkTime(startIso, endIso) {
  if (!startIso && !endIso) {
    return { primary: "Thời gian linh hoạt", secondary: "" };
  }
  const start = startIso ? new Date(startIso) : null;
  const end = endIso ? new Date(endIso) : null;

  if (start && end && !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
    const hours = (end.getTime() - start.getTime()) / (1000 * 60 * 60);
    const hoursText =
      hours > 0 ? ` (${Number.isInteger(hours) ? hours : hours.toFixed(1)} tiếng)` : "";
    return {
      primary: `${formatClock(start)} - ${formatClock(end)}`,
      secondary: `${start.toLocaleDateString("vi-VN")}${hoursText}`,
    };
  }

  const single = start || end;
  if (single && !Number.isNaN(single.getTime())) {
    return {
      primary: formatClock(single),
      secondary: single.toLocaleDateString("vi-VN"),
    };
  }
  return { primary: "Thời gian linh hoạt", secondary: "" };
}

function formatVnd(value) {
  return `${Number(value).toLocaleString("vi-VN")}đ`;
}

function isPostExpired(endIso) {
  if (!endIso) return false;
  const ms = new Date(endIso).getTime();
  return !Number.isNaN(ms) && ms <= Date.now();
}

function getInitialLetter(name) {
  const cleaned = (name || "U").trim();
  return cleaned ? cleaned[0].toUpperCase() : "U";
}

function AvatarImg({ avatarUrl, alt, className = "nav-avatar-img", fallback = null }) {
  const [failedUrl, setFailedUrl] = useState(null);
  if (!avatarUrl || failedUrl === avatarUrl) {
    return fallback;
  }
  return (
    <img
      className={className}
      src={apiUrl(`/uploads/${avatarUrl}`)}
      alt={alt || "Avatar"}
      onError={() => setFailedUrl(avatarUrl)}
    />
  );
}

function CommentRow({
  comment,
  currentUser,
  onReply,
  onDelete,
  deletingId,
  onAuthorClick,
}) {
  const canDelete =
    currentUser &&
    (comment.user_id === currentUser.id || currentUser.role === "admin");

  return (
    <div className="jc-comment-item">
      <button
        type="button"
        className="jc-comment-avatar-btn"
        aria-label={`Xem hồ sơ của ${comment.author?.username || "Người dùng"}`}
        onClick={(e) => onAuthorClick?.(comment.user_id, e)}
      >
        <span className="jc-comment-avatar">
          <AvatarImg
            avatarUrl={comment.author?.avatar_url}
            alt={comment.author?.username || "Người dùng"}
            className="jc-comment-avatar-img"
            fallback={getInitialLetter(comment.author?.username)}
          />
        </span>
      </button>
      <div className="jc-comment-body-wrap">
        <div className="jc-comment-bubble">
          <div className="jc-comment-author">
            <button
              type="button"
              className="jc-comment-author-btn"
              onClick={(e) => onAuthorClick?.(comment.user_id, e)}
            >
              {comment.author?.username || "Người dùng"}
            </button>
          </div>
          <div className="jc-comment-text">
            {comment.reply_to_username && (
              <span className="jc-reply-mention">
                @{comment.reply_to_username}
              </span>
            )}
            {comment.content}
          </div>
        </div>
        <div className="jc-comment-meta">
          <span>{formatRelativeTime(comment.created_at)}</span>
          <button
            type="button"
            className="jc-comment-action"
            onClick={() => onReply(comment)}
          >
            Trả lời
          </button>
          {canDelete && (
            <button
              type="button"
              className="jc-comment-action danger"
              disabled={deletingId === comment.id}
              onClick={() => onDelete(comment.id)}
            >
              {deletingId === comment.id ? "Đang xóa..." : "Xóa"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function PostContent({
  job,
  isOwner,
  inModal,
  expanded,
  onToggleExpand,
  onOpenModal,
  onOpenLightbox,
  onReactionToggle,
  onSaveToggle,
  onApplyToggle,
  onEditClick,
  onDeleteClick,
  onShare,
  copied,
  onNavigateChat,
  onFocusCommentInput,
  onAuthorClick,
}) {
  const [gearOpen, setGearOpen] = useState(false);
  const gearWrapRef = useRef(null);

  useEffect(() => {
    if (!gearOpen) return;
    const handlePointerDown = (e) => {
      if (gearWrapRef.current && !gearWrapRef.current.contains(e.target)) {
        setGearOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setGearOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [gearOpen]);

  const isSeeking = job.post_type === "seeking";
  const isLiked = Boolean(job.my_reaction);
  const isSaved = Boolean(job.is_saved);
  const isExpired = isPostExpired(job.end_time);
  const remainingMainSlots = Math.max(
    0,
    (job.max_workers || 1) - (job.accepted_workers_count || 0),
  );
  const remainingBackupSlots = Math.max(
    0,
    Number(job.backup_slots || 0) - Number(job.standby_workers_count || 0),
  );
  const reqStatus = job.my_request_status || (job.applied ? "pending" : null);
  const noSlotsLeft =
    !isSeeking &&
    remainingMainSlots <= 0 &&
    remainingBackupSlots <= 0;
  const mediaPaths = Array.isArray(job.image_urls) ? job.image_urls : [];
  const visibleMedia = mediaPaths.slice(0, 3);
  const extraMediaCount = Math.max(0, mediaPaths.length - 3);
  const isSingleImage =
    visibleMedia.length === 1 && !isVideoPath(visibleMedia[0]);
  const collageClass = [
    "jc-media-collage",
    `count-${Math.min(visibleMedia.length, 3)}`,
    isSingleImage ? "single-image" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const hasCoords =
    job.lat !== null &&
    job.lat !== undefined &&
    job.lng !== null &&
    job.lng !== undefined;
  const mapUrl = hasCoords
    ? `https://www.openstreetmap.org/?mlat=${job.lat}&mlon=${job.lng}#map=16/${job.lat}/${job.lng}`
    : null;

  const workTime = formatWorkTime(job.start_time, job.end_time);
  const unitLabel = job.wage_unit === "hour" ? "Giờ" : "Ca";
  const hasWage = job.wage_amount !== null && job.wage_amount !== undefined;
  const hasUrgentBonus = !isSeeking && job.is_urgent && Number(job.urgent_bonus) > 0;
  const totalWithBonus = hasWage
    ? Number(job.wage_amount) + Number(job.urgent_bonus || 0)
    : null;

  const hasExpandableDetails = Boolean(job.content || job.note);
  const showDetails = inModal || expanded;
  const trustScore = job.author?.trust_score ?? 95;
  const relativeTime = formatRelativeTime(job.created_at);
  const skillSummary = job.content || job.note || "Chưa cập nhật mô tả kinh nghiệm.";

  const handleAreaClick = () => {
    if (!inModal) onOpenModal();
  };

  return (
    <>
      {/* Header: Tác giả + Badge */}
      <div className="jc-header">
        <div className="jc-author">
          <button
            type="button"
            className="jc-author-avatar-btn"
            aria-label={`Xem hồ sơ của ${job.author?.username || "Người dùng"}`}
            onClick={(e) => onAuthorClick?.(job.user_id, e)}
          >
            <div className="jc-avatar-wrap">
              <div className={`avatar ${job.avatarClass || "shirt-white"}`}>
                <AvatarImg
                  avatarUrl={job.author?.avatar_url}
                  alt={job.author?.username || "Người dùng"}
                />
              </div>
              <span className="jc-online-dot"></span>
            </div>
          </button>
          <div className="jc-author-meta">
            <div className="jc-author-top">
              <button
                type="button"
                className="jc-author-name-btn"
                onClick={(e) => onAuthorClick?.(job.user_id, e)}
              >
                <span className="jc-author-name">
                  {job.author?.username || "Người dùng"}
                </span>
              </button>
              <span className="jc-dot-sep">•</span>
              <span className="jc-trust-pill">
                <i className="bi bi-star-fill"></i>
                <span>{trustScore}% Uy tín</span>
              </span>
            </div>
            <div className="jc-author-sub">
              {isSeeking ? "Người tìm việc" : "Người thuê"}
              {relativeTime ? ` • ${relativeTime}` : ""}
            </div>
          </div>
        </div>

        <div className="jc-badges">
          {job.is_urgent && (
            <span className="jc-badge jc-badge-urgent">
              <i className="bi bi-fire"></i>
              <span>{isSeeking ? "CẦN VIỆC NGAY" : "TUYỂN GẤP"}</span>
            </span>
          )}
          {!isSeeking && job.is_guaranteed && (
            <span className="jc-badge jc-badge-guaranteed">
              <i className="bi bi-shield-check"></i>
              <span>BẢO LÃNH THANH TOÁN</span>
            </span>
          )}
          <span className="jc-badge jc-badge-type">
            <i className={`bi ${isSeeking ? "bi-person-badge" : "bi-briefcase"}`}></i>
            <span>
              {isSeeking ? "Tìm việc làm" : `Việc Casual / ${unitLabel}`}
            </span>
          </span>

          {isOwner && (
            <div className="jc-gear-wrap" ref={gearWrapRef}>
              <button
                type="button"
                className={`jc-gear-btn ${gearOpen ? "active" : ""}`}
                aria-label="Quản lý bài đăng"
                aria-expanded={gearOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setGearOpen((prev) => !prev);
                }}
              >
                <i className="bi bi-gear-fill"></i>
              </button>

              {gearOpen && (
                <div className="jc-gear-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="jc-gear-item"
                    onClick={() => {
                      setGearOpen(false);
                      onEditClick?.();
                    }}
                  >
                    <i className="bi bi-pencil-square"></i>
                    <span>Sửa bài đăng</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="jc-gear-item danger"
                    onClick={() => {
                      setGearOpen(false);
                      onDeleteClick?.();
                    }}
                  >
                    <i className="bi bi-trash3"></i>
                    <span>Xóa bài đăng</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Tiêu đề bài đăng */}
      <h2
        className={`jc-title ${!inModal ? "jc-clickable-area" : ""}`}
        onClick={handleAreaClick}
      >
        {job.title}
      </h2>

      {/* Thân 2 cột cố định: Lưới 4 ô + Media collage */}
      <div className="jc-main-grid">
        <div
          className={`jc-info-grid ${!inModal ? "jc-clickable-area" : ""}`}
          onClick={handleAreaClick}
        >
          <div className="jc-info-box">
            <div className="jc-info-head">
              <i className="bi bi-geo-alt"></i>
              <span>{isSeeking ? "Khu vực mong muốn" : "Địa điểm làm việc"}</span>
            </div>
            <div className="jc-info-text">
              {job.work_address || "Chưa cập nhật địa điểm"}
            </div>
            {mapUrl && (
              <a
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="jc-map-link"
                onClick={(e) => e.stopPropagation()}
              >
                Xem bản đồ
              </a>
            )}
          </div>

          <div className="jc-info-box">
            <div className="jc-info-head">
              <i className="bi bi-clock"></i>
              <span>{isSeeking ? "Thời gian sẵn sàng" : "Thời gian làm việc"}</span>
            </div>
            <div className="jc-info-text jc-info-strong">{workTime.primary}</div>
            {workTime.secondary && (
              <div className="jc-info-sub">{workTime.secondary}</div>
            )}
            {isSeeking && job.is_urgent && (
              <div className="jc-info-sub">Sẵn sàng làm ngay hôm nay</div>
            )}
          </div>

          <div className="jc-info-box">
            <div className="jc-info-head">
              <i className="bi bi-cash-coin"></i>
              <span>{isSeeking ? "Lương mong muốn" : "Tiền công & Thưởng"}</span>
            </div>
            <div className="jc-info-text jc-info-strong">
              {hasWage ? `${formatVnd(job.wage_amount)} / ${unitLabel}` : "Thỏa thuận"}
            </div>
            {hasUrgentBonus && (
              <>
                <div className="jc-info-sub">
                  Thưởng khẩn cấp: +{formatVnd(job.urgent_bonus)}
                </div>
                {totalWithBonus !== null && job.wage_unit !== "hour" && (
                  <div className="jc-info-sub">
                    (Tổng: {formatVnd(totalWithBonus)}/ca)
                  </div>
                )}
              </>
            )}
            {!isSeeking && job.is_guaranteed && (
              <div className="jc-info-sub">Đã ký quỹ bảo lãnh thanh toán</div>
            )}
          </div>

          {isSeeking ? (
            <div className="jc-info-box">
              <div className="jc-info-head">
                <i className="bi bi-mortarboard"></i>
                <span>Kinh nghiệm &amp; Kỹ năng</span>
              </div>
              <div className="jc-info-text clamp-3">{skillSummary}</div>
            </div>
          ) : (
            <div className="jc-info-box">
              <div className="jc-info-head">
                <i className="bi bi-people"></i>
                <span>Số lượng tuyển dụng</span>
              </div>
              <div className="jc-info-text jc-info-strong">
                Cần tuyển: {String(job.max_workers || 1).padStart(2, "0")} người
              </div>
              <div className="jc-info-sub">
                (Còn trống: {remainingMainSlots}/{job.max_workers || 1})
              </div>
              {job.backup_slots > 0 && (
                <div className="jc-info-sub">
                  {String(job.backup_slots).padStart(2, "0")} suất dự phòng (còn{" "}
                  {remainingBackupSlots}/{job.backup_slots})
                </div>
              )}
            </div>
          )}
        </div>

        <div className={collageClass}>
          {visibleMedia.length === 0 ? (
            <>
              <i className="bi bi-images"></i>
              <span>Chưa đính kèm ảnh / video</span>
            </>
          ) : (
            visibleMedia.map((path, idx) => {
              const src = apiUrl(`/uploads/${path}`);
              const isVideo = isVideoPath(path);
              const showMore = idx === 2 && extraMediaCount > 0;
              return (
                <button
                  key={`${path}-${idx}`}
                  type="button"
                  className={`jc-media-tile ${isVideo ? "is-video" : ""}`}
                  aria-label={`Xem tệp đính kèm ${idx + 1}`}
                  onClick={() => onOpenLightbox(idx)}
                >
                  {isVideo ? (
                    <>
                      <video src={src} muted preload="metadata" />
                      <span className="jc-play-badge">
                        <i className="bi bi-play-fill"></i>
                      </span>
                    </>
                  ) : (
                    <img src={src} alt={job.title} loading="lazy" />
                  )}
                  {showMore && (
                    <span className="jc-more-overlay">+{extraMediaCount} ảnh</span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Chi tiết mở rộng */}
      {showDetails && hasExpandableDetails && (
        <div className="jc-expanded-details">
          {job.content && (
            <div className="jc-detail-block">
              <h4>
                {isSeeking
                  ? "Giới thiệu bản thân & kinh nghiệm:"
                  : "Mô tả công việc:"}
              </h4>
              <p>{job.content}</p>
            </div>
          )}
          {job.note && (
            <div className="jc-detail-block">
              <h4>Yêu cầu &amp; Ghi chú:</h4>
              <p>{job.note}</p>
            </div>
          )}
        </div>
      )}

      {!inModal && hasExpandableDetails && (
        <button
          type="button"
          className="jc-expand-btn"
          aria-expanded={expanded}
          onClick={onToggleExpand}
        >
          <span>{expanded ? "Thu gọn" : "Xem thêm"}</span>
          <i className={`bi ${expanded ? "bi-chevron-up" : "bi-chevron-right"}`}></i>
        </button>
      )}

      {/* Footer: Thống kê + Hành động */}
      <div className="jc-footer">
        <div className="jc-stats-group">
          <button
            type="button"
            className={`jc-stat-btn ${isLiked ? "liked" : ""}`}
            onClick={() => onReactionToggle?.(job.id)}
          >
            <i className={`bi ${isLiked ? "bi-heart-fill" : "bi-heart"}`}></i>
            <span>{job.reaction_count || 0} cảm xúc</span>
          </button>

          <button
            type="button"
            className="jc-stat-btn"
            onClick={inModal ? onFocusCommentInput : onOpenModal}
          >
            <i className="bi bi-chat"></i>
            <span>{job.comment_count || 0} bình luận</span>
          </button>

          <button type="button" className="jc-stat-btn" onClick={onShare}>
            <i className="bi bi-reply"></i>
            <span>{copied ? "Đã sao chép link" : "Chia sẻ"}</span>
          </button>
        </div>

        <div className="jc-actions-group">
          <button
            type="button"
            className={`jc-btn-outline ${isSaved ? "saved" : ""}`}
            onClick={() => onSaveToggle?.(job.id)}
          >
            <i className={`bi ${isSaved ? "bi-bookmark-fill" : "bi-bookmark"}`}></i>
            <span>
              {isSaved
                ? "Đã lưu"
                : isSeeking
                  ? "Lưu hồ sơ"
                  : "Lưu tin"}
            </span>
          </button>

          <button
            type="button"
            className="jc-btn-outline"
            onClick={onNavigateChat}
          >
            <i className="bi bi-chat-dots"></i>
            <span>Trò chuyện</span>
          </button>

          {!isOwner && (
            <button
              type="button"
              className={`jc-btn-primary ${reqStatus ? "applied" : ""}`}
              disabled={Boolean(reqStatus) || isExpired || noSlotsLeft}
              onClick={() => onApplyToggle?.(job)}
            >
              <i
                className={`bi ${
                  reqStatus
                    ? "bi-check-circle-fill"
                    : isExpired || noSlotsLeft
                      ? "bi-clock-history"
                      : isSeeking
                        ? "bi-send-check-fill"
                        : "bi-lightning-charge-fill"
                }`}
              ></i>
              <span>
                {reqStatus === "accepted" || reqStatus === "moving"
                  ? "Đã nhận việc"
                  : reqStatus === "standby"
                    ? "Đã nhận dự phòng"
                    : reqStatus === "completed"
                      ? "Đã hoàn thành"
                      : reqStatus === "disputed"
                        ? "Đang khiếu nại"
                        : reqStatus === "abandoned"
                          ? "Đã bỏ ca"
                          : reqStatus === "pending"
                            ? isSeeking
                              ? "Đã gửi lời mời"
                              : "Đã ứng tuyển"
                            : isExpired
                              ? "Đã kết thúc"
                              : noSlotsLeft
                                ? "Đã đủ người"
                                : isSeeking
                                  ? "Mời nhận việc"
                                  : "Ứng tuyển ngay"}
              </span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}

export default function JobCard({
  job,
  currentUser,
  onReactionToggle,
  onSaveToggle,
  onCommentCountChange,
  onApplyToggle,
  onEditPost,
  onDeletePost,
}) {
  const [expanded, setExpanded] = useState(false);
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [lightboxIdx, setLightboxIdx] = useState(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(null);
  const commentInputRef = useRef(null);
  const navigate = useNavigate();

  const isOwner = Boolean(currentUser && currentUser.id === job.user_id);

  // State bình luận (lazy-load khi mở modal bài đăng)
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentsError, setCommentsError] = useState("");
  const [comments, setComments] = useState([]);
  const [visibleRepliesByParent, setVisibleRepliesByParent] = useState({});
  const [commentText, setCommentText] = useState("");
  const [replyTarget, setReplyTarget] = useState(null);
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState(null);

  const mediaPaths = Array.isArray(job.image_urls) ? job.image_urls : [];

  const { rootComments, repliesByParent } = useMemo(() => {
    const roots = [];
    const replyMap = new Map();
    const rootIds = new Set();

    comments.forEach((c) => {
      if (!c.parent_id) {
        roots.push(c);
        rootIds.add(c.id);
      }
    });
    comments.forEach((c) => {
      if (c.parent_id) {
        if (!rootIds.has(c.parent_id)) {
          roots.push(c);
          return;
        }
        const arr = replyMap.get(c.parent_id) || [];
        arr.push(c);
        replyMap.set(c.parent_id, arr);
      }
    });

    return { rootComments: roots, repliesByParent: replyMap };
  }, [comments]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Lock body scroll & Escape handling for Facebook-style post modal
  useEffect(() => {
    if (!postModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKey = (e) => {
      if (e.key === "Escape" && lightboxIdx === null && !confirmDeleteOpen) {
        setPostModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKey);
    };
  }, [postModalOpen, lightboxIdx, confirmDeleteOpen]);

  // Escape closes delete confirmation dialog (unless delete is in progress)
  useEffect(() => {
    if (!confirmDeleteOpen) return;
    const handleKey = (e) => {
      if (e.key === "Escape" && !deletingPost) {
        setConfirmDeleteOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [confirmDeleteOpen, deletingPost]);

  // Keyboard navigation for Lightbox (takes priority over post modal)
  useEffect(() => {
    if (lightboxIdx === null) return;
    const handleKey = (e) => {
      if (e.key === "Escape") {
        setLightboxIdx(null);
      } else if (e.key === "ArrowLeft") {
        setLightboxIdx((i) => (i > 0 ? i - 1 : mediaPaths.length - 1));
      } else if (e.key === "ArrowRight") {
        setLightboxIdx((i) => (i + 1) % mediaPaths.length);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [lightboxIdx, mediaPaths.length]);

  const handleOpenPostModal = async () => {
    setPostModalOpen(true);
    if (commentsLoaded || loadingComments) return;

    setLoadingComments(true);
    setCommentsError("");
    try {
      const res = await apiFetch(`/api/posts/${job.id}/comments`);
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không tải được bình luận"));
      }
      const data = await res.json();
      setComments(data);
      setCommentsLoaded(true);
    } catch (err) {
      setCommentsError(err.message);
    } finally {
      setLoadingComments(false);
    }
  };

  const handleReplyClick = (comment) => {
    setReplyTarget(comment);
    commentInputRef.current?.focus();
  };

  const handleSubmitComment = async (e) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed || postingComment) return;

    setPostingComment(true);
    setCommentsError("");
    try {
      const res = await apiFetch(`/api/posts/${job.id}/comments`, {
        method: "POST",
        body: JSON.stringify({
          content: trimmed,
          parent_id: replyTarget ? replyTarget.id : null,
        }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không gửi được bình luận"));
      }
      const created = await res.json();
      const nextComments = [...comments, created];
      setComments(nextComments);
      setCommentsLoaded(true);
      setCommentText("");
      setReplyTarget(null);

      // Ensure newly posted reply is immediately visible under its parent
      if (created.parent_id) {
        const replyTotal = nextComments.filter(
          (c) => c.parent_id === created.parent_id,
        ).length;
        setVisibleRepliesByParent((prev) => ({
          ...prev,
          [created.parent_id]: Math.max(
            prev[created.parent_id] || 0,
            replyTotal,
          ),
        }));
      }

      onCommentCountChange?.(job.id, (prevCount) => prevCount + 1);
    } catch (err) {
      setCommentsError(err.message);
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (commentId) => {
    if (deletingCommentId) return;
    setDeletingCommentId(commentId);
    setCommentsError("");
    try {
      const res = await apiFetch(`/api/posts/${job.id}/comments/${commentId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không xóa được bình luận"));
      }
      const data = await res.json();
      setComments((prev) =>
        prev.filter((c) => c.id !== commentId && c.parent_id !== commentId),
      );
      if (replyTarget && (replyTarget.id === commentId || replyTarget.parent_id === commentId)) {
        setReplyTarget(null);
      }
      onCommentCountChange?.(job.id, data.comment_count);
    } catch (err) {
      setCommentsError(err.message);
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?post=${job.id}`;
    try {
      await navigator.clipboard?.writeText(shareUrl);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Sao chép liên kết bài đăng:", shareUrl);
    }
  };

  const handleEditAction = () => {
    setPostModalOpen(false);
    onEditPost?.(job);
  };

  const handleOpenAuthorProfile = (targetUserId, event) => {
    event?.stopPropagation?.();
    if (!targetUserId) return;
    setPostModalOpen(false);
    navigate(`/users/${targetUserId}`);
  };

  const handleOpenDeleteConfirm = () => {
    setDeleteError("");
    setConfirmDeleteOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (deletingPost) return;
    setDeletingPost(true);
    setDeleteError("");
    try {
      await onDeletePost?.(job.id);
      setConfirmDeleteOpen(false);
      setPostModalOpen(false);
    } catch (err) {
      setDeleteError(err.message || "Không xóa được bài đăng");
    } finally {
      setDeletingPost(false);
    }
  };

  return (
    <>
      {/* Thẻ bài đăng gọn trên bảng tin (không hiện bình luận cha để tránh đẩy dài feed) */}
      <article className="jc-card">
        <PostContent
          job={job}
          isOwner={isOwner}
          inModal={false}
          expanded={expanded}
          onToggleExpand={() => setExpanded((prev) => !prev)}
          onOpenModal={handleOpenPostModal}
          onOpenLightbox={setLightboxIdx}
          onReactionToggle={onReactionToggle}
          onSaveToggle={onSaveToggle}
          onApplyToggle={onApplyToggle}
          onEditClick={handleEditAction}
          onDeleteClick={handleOpenDeleteConfirm}
          onShare={handleShare}
          copied={copied}
          onNavigateChat={() =>
            navigate(
              isOwner || !job.user_id
                ? "/chat"
                : `/chat?userId=${job.user_id}&postId=${job.id}`
            )
          }
          onAuthorClick={handleOpenAuthorProfile}
        />
      </article>

      {/* Mockup Popup nổi kiểu Facebook khi bấm vào Bình luận hoặc khu vực bài đăng */}
      {postModalOpen && (
        <div
          className="jc-post-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Bài viết của ${job.author?.username || "Người dùng"}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPostModalOpen(false);
          }}
        >
          <div className="jc-post-modal-card">
            <div className="jc-post-modal-header">
              <h3>Bài viết của {job.author?.username || "Người dùng"}</h3>
              <button
                type="button"
                className="jc-post-modal-close"
                aria-label="Đóng"
                onClick={() => setPostModalOpen(false)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            <div className="jc-post-modal-scroll">
              <PostContent
                job={job}
                isOwner={isOwner}
                inModal={true}
                expanded={true}
                onOpenModal={() => {}}
                onOpenLightbox={setLightboxIdx}
                onReactionToggle={onReactionToggle}
                onSaveToggle={onSaveToggle}
                onApplyToggle={(targetJob) => {
                  setPostModalOpen(false);
                  onApplyToggle?.(targetJob);
                }}
                onEditClick={handleEditAction}
                onDeleteClick={handleOpenDeleteConfirm}
                onShare={handleShare}
                copied={copied}
                onNavigateChat={() => {
                  setPostModalOpen(false);
                  navigate(
                    isOwner || !job.user_id
                      ? "/chat"
                      : `/chat?userId=${job.user_id}&postId=${job.id}`
                  );
                }}
                onFocusCommentInput={() => commentInputRef.current?.focus()}
                onAuthorClick={handleOpenAuthorProfile}
              />

              {/* Danh sách tất cả bình luận cha */}
              <div className="jc-comments-panel">
                {loadingComments && (
                  <p className="jc-comments-status">Đang tải bình luận...</p>
                )}
                {commentsError && (
                  <p className="jc-comments-error">{commentsError}</p>
                )}

                {!loadingComments && rootComments.length === 0 && (
                  <p className="jc-comments-status">
                    Chưa có bình luận nào. Hãy là người đầu tiên!
                  </p>
                )}

                {rootComments.length > 0 && (
                  <div className="jc-comments-list">
                    {rootComments.map((root) => {
                      const replies = repliesByParent.get(root.id) || [];
                      const shownCount = visibleRepliesByParent[root.id] || 0;
                      const visibleReplies =
                        shownCount > 0 ? replies.slice(0, shownCount) : [];
                      const remaining = replies.length - visibleReplies.length;

                      return (
                        <div key={root.id} className="jc-comment-thread">
                          <CommentRow
                            comment={root}
                            currentUser={currentUser}
                            onReply={handleReplyClick}
                            onDelete={handleDeleteComment}
                            deletingId={deletingCommentId}
                            onAuthorClick={handleOpenAuthorProfile}
                          />

                          {visibleReplies.length > 0 && (
                            <div className="jc-comment-replies">
                              {visibleReplies.map((reply) => (
                                <CommentRow
                                  key={reply.id}
                                  comment={reply}
                                  currentUser={currentUser}
                                  onReply={handleReplyClick}
                                  onDelete={handleDeleteComment}
                                  deletingId={deletingCommentId}
                                  onAuthorClick={handleOpenAuthorProfile}
                                />
                              ))}
                            </div>
                          )}

                          {replies.length > 0 && (
                            <div className="jc-replies-controls">
                              {shownCount === 0 ? (
                                <button
                                  type="button"
                                  className="jc-replies-toggle-btn"
                                  onClick={() =>
                                    setVisibleRepliesByParent((prev) => ({
                                      ...prev,
                                      [root.id]: REPLIES_PAGE_SIZE,
                                    }))
                                  }
                                >
                                  <i className="bi bi-arrow-return-right"></i>
                                  <span>
                                    Xem thêm {replies.length} phản hồi
                                  </span>
                                </button>
                              ) : (
                                <>
                                  {remaining > 0 && (
                                    <button
                                      type="button"
                                      className="jc-replies-toggle-btn"
                                      onClick={() =>
                                        setVisibleRepliesByParent((prev) => ({
                                          ...prev,
                                          [root.id]:
                                            (prev[root.id] || 0) +
                                            REPLIES_PAGE_SIZE,
                                        }))
                                      }
                                    >
                                      <i className="bi bi-arrow-return-right"></i>
                                      <span>
                                        Xem thêm{" "}
                                        {Math.min(REPLIES_PAGE_SIZE, remaining)}{" "}
                                        phản hồi (còn {remaining})
                                      </span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="jc-replies-toggle-btn muted"
                                    onClick={() =>
                                      setVisibleRepliesByParent((prev) => ({
                                        ...prev,
                                        [root.id]: 0,
                                      }))
                                    }
                                  >
                                    Thu gọn phản hồi
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Ô nhập bình luận cố định ở đáy modal */}
            <div className="jc-post-modal-composer">
              {replyTarget && (
                <div className="jc-reply-banner">
                  <span>
                    Đang trả lời <strong>@{replyTarget.author?.username}</strong>
                  </span>
                  <button type="button" onClick={() => setReplyTarget(null)}>
                    Hủy
                  </button>
                </div>
              )}

              <form onSubmit={handleSubmitComment} className="jc-comment-form">
                <input
                  ref={commentInputRef}
                  type="text"
                  maxLength={1000}
                  placeholder={
                    replyTarget
                      ? `Trả lời @${replyTarget.author?.username}...`
                      : "Viết bình luận..."
                  }
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  disabled={postingComment}
                />
                <button
                  type="submit"
                  disabled={postingComment || !commentText.trim()}
                >
                  {postingComment ? "Đang gửi..." : "Gửi"}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox xem ảnh / video lớn */}
      {lightboxIdx !== null && mediaPaths[lightboxIdx] && (
        <div
          className="jc-lightbox-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxIdx(null);
          }}
        >
          <button
            type="button"
            className="jc-lightbox-close"
            aria-label="Đóng"
            onClick={() => setLightboxIdx(null)}
          >
            <i className="bi bi-x-lg"></i>
          </button>

          {mediaPaths.length > 1 && (
            <button
              type="button"
              className="jc-lightbox-nav prev"
              aria-label="Tệp trước"
              onClick={() =>
                setLightboxIdx((i) => (i > 0 ? i - 1 : mediaPaths.length - 1))
              }
            >
              <i className="bi bi-chevron-left"></i>
            </button>
          )}

          <div className="jc-lightbox-content">
            {isVideoPath(mediaPaths[lightboxIdx]) ? (
              <video
                src={apiUrl(`/uploads/${mediaPaths[lightboxIdx]}`)}
                controls
                autoPlay
              />
            ) : (
              <img
                src={apiUrl(`/uploads/${mediaPaths[lightboxIdx]}`)}
                alt={`${job.title} (${lightboxIdx + 1})`}
              />
            )}
          </div>

          {mediaPaths.length > 1 && (
            <button
              type="button"
              className="jc-lightbox-nav next"
              aria-label="Tệp tiếp theo"
              onClick={() => setLightboxIdx((i) => (i + 1) % mediaPaths.length)}
            >
              <i className="bi bi-chevron-right"></i>
            </button>
          )}

          <div className="jc-lightbox-counter">
            {lightboxIdx + 1} / {mediaPaths.length}
          </div>
        </div>
      )}

      {/* Popup xác nhận xóa bài đăng */}
      {confirmDeleteOpen && (
        <div
          className="jc-confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`confirm-del-${job.id}`}
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingPost) {
              setConfirmDeleteOpen(false);
            }
          }}
        >
          <div className="jc-confirm-card">
            <h4 id={`confirm-del-${job.id}`}>Xóa bài đăng này?</h4>
            <p>
              Bạn có chắc muốn xóa bài đăng{" "}
              <strong>&ldquo;{job.title}&rdquo;</strong>? Hành động này sẽ ẩn
              bài viết khỏi bảng tin và không thể hoàn tác.
            </p>
            {deleteError && <p className="jc-comments-error">{deleteError}</p>}
            <div className="jc-confirm-actions">
              <button
                type="button"
                className="jc-confirm-cancel"
                disabled={deletingPost}
                onClick={() => setConfirmDeleteOpen(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                className="jc-confirm-delete"
                disabled={deletingPost}
                onClick={handleConfirmDelete}
              >
                {deletingPost ? "Đang xóa..." : "Xóa bài"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
