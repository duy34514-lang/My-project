import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch, parseApiError } from "../lib/api.js";
import "../styles/invites.css";

function formatWageLabel(amount, unit) {
  if (amount == null) return "Thỏa thuận";
  const u = unit === "hour" ? "Giờ" : "Ca";
  return `${Number(amount).toLocaleString("vi-VN")}đ / ${u}`;
}

export default function JobRequestModal({
  mode = "apply",
  post = null,
  targetWorker = null,
  onClose,
  onSuccess,
}) {
  const isInvite = mode === "invite";
  const isSeekingTarget = Boolean(post && post.post_type === "seeking");

  const [hiringPosts, setHiringPosts] = useState([]);
  const [loadingPosts, setLoadingPosts] = useState(isInvite);
  const [selectedHiringPostId, setSelectedHiringPostId] = useState("");
  const [slotType, setSlotType] = useState("main");
  const [agreedWage, setAgreedWage] = useState(
    post?.wage_amount != null ? String(post.wage_amount) : ""
  );
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onClose, submitting]);

  useEffect(() => {
    if (!isInvite) return undefined;
    let active = true;

    apiFetch("/api/job-requests/my-open-hiring-posts")
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          throw new Error(
            await parseApiError(res, "Không tải được danh sách bài tuyển dụng")
          );
        }
        const rows = await res.json();
        if (!active) return;
        const list = Array.isArray(rows) ? rows : [];
        setHiringPosts(list);
        if (list.length > 0) {
          setSelectedHiringPostId(String(list[0].id));
          if (list[0].wage_amount != null) {
            setAgreedWage(String(list[0].wage_amount));
          }
        }
      })
      .catch((err) => {
        if (active) setErrorMsg(err.message || "Lỗi tải bài tuyển dụng");
      })
      .finally(() => {
        if (active) setLoadingPosts(false);
      });

    return () => {
      active = false;
    };
  }, [isInvite]);

  const activePost = useMemo(() => {
    if (!isInvite) return post;
    const found = hiringPosts.find(
      (item) => String(item.id) === String(selectedHiringPostId)
    );
    if (found) return found;
    return isSeekingTarget ? post : null;
  }, [hiringPosts, isInvite, isSeekingTarget, post, selectedHiringPostId]);

  const supportsBackup = Boolean(
    activePost &&
      (activePost.post_type == null || activePost.post_type === "hiring") &&
      Number(activePost.backup_slots || 0) > 0
  );

  const handleSelectPostChange = (nextId) => {
    setSelectedHiringPostId(nextId);
    const chosen = hiringPosts.find((p) => String(p.id) === String(nextId));
    if (chosen) {
      setAgreedWage(chosen.wage_amount != null ? String(chosen.wage_amount) : "");
      if (Number(chosen.backup_slots || 0) <= 0) {
        setSlotType("main");
      }
    }
  };

  const resolvedWorkerId = targetWorker?.id || post?.user_id || null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !activePost) return;

    setErrorMsg("");
    setSubmitting(true);
    try {
      const payload = {
        post_id: activePost.id,
        request_type: isInvite ? "invite" : "apply",
        slot_type: supportsBackup ? slotType : "main",
        message: message.trim() || null,
      };

      if (isInvite) {
        payload.worker_id = resolvedWorkerId;
        if (agreedWage !== "") {
          const parsedWage = Number(agreedWage);
          if (Number.isNaN(parsedWage) || parsedWage < 0) {
            throw new Error("Mức lương đề xuất không hợp lệ");
          }
          payload.agreed_wage = Math.round(parsedWage);
        }
      }

      const res = await apiFetch("/api/job-requests", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(
          await parseApiError(
            res,
            isInvite ? "Không gửi được lời mời" : "Không gửi được đơn ứng tuyển"
          )
        );
      }
      const created = await res.json();
      window.dispatchEvent(new Event("job-requests-updated"));
      onSuccess?.(created);
    } catch (err) {
      setErrorMsg(err.message || "Có lỗi xảy ra");
    } finally {
      setSubmitting(false);
    }
  };

  const effectivePost = activePost || post;
  const recipientName =
    targetWorker?.username || post?.author?.username || "Ứng viên";

  return (
    <div
      className="jr-modal-overlay"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="jr-modal-card">
        <div className="jr-modal-header">
          <h3>
            {isInvite ? `Gửi lời mời cho ${recipientName}` : "Xác nhận ứng tuyển"}
          </h3>
          <button
            type="button"
            className="jr-modal-close"
            aria-label="Đóng"
            disabled={submitting}
            onClick={onClose}
          >
            <i className="bi bi-x-lg"></i>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="jr-modal-body">
          {isInvite && loadingPosts && (
            <p className="jr-modal-note">Đang tải danh sách tin tuyển dụng...</p>
          )}

          {isInvite && !loadingPosts && hiringPosts.length > 0 && (
            <div className="jr-field">
              <label htmlFor="jr-hiring-select">Chọn tin tuyển dụng của bạn</label>
              <select
                id="jr-hiring-select"
                value={selectedHiringPostId}
                onChange={(e) => handleSelectPostChange(e.target.value)}
              >
                {hiringPosts.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} • {formatWageLabel(item.wage_amount, item.wage_unit)} (
                    {item.accepted_workers_count}/{item.max_workers} chính)
                  </option>
                ))}
              </select>
            </div>
          )}

          {isInvite && !loadingPosts && hiringPosts.length === 0 && !isSeekingTarget && (
            <div className="jr-modal-warning">
              <p>
                Bạn chưa có bài tuyển dụng (Hiring) đang mở nào để gắn vào lời mời.
              </p>
              <Link to="/" onClick={onClose} className="jr-link-btn">
                Về bảng tin để đăng bài tuyển dụng
              </Link>
            </div>
          )}

          {effectivePost && (
            <div className="jr-post-preview">
              <div className="jr-post-preview-title">{effectivePost.title}</div>
              <div className="jr-post-preview-meta">
                <span>
                  <i className="bi bi-cash-coin"></i>{" "}
                  {formatWageLabel(
                    effectivePost.wage_amount,
                    effectivePost.wage_unit
                  )}
                </span>
                {effectivePost.work_address && (
                  <span>
                    <i className="bi bi-geo-alt"></i> {effectivePost.work_address}
                  </span>
                )}
              </div>
            </div>
          )}

          {supportsBackup && (
            <div className="jr-field">
              <label>Loại suất tham gia</label>
              <div className="jr-slot-pills">
                <button
                  type="button"
                  className={`jr-slot-pill ${slotType === "main" ? "active" : ""}`}
                  onClick={() => setSlotType("main")}
                >
                  Suất chính thức (Main)
                </button>
                <button
                  type="button"
                  className={`jr-slot-pill ${slotType === "backup" ? "active" : ""}`}
                  onClick={() => setSlotType("backup")}
                >
                  Suất dự phòng (Backup)
                </button>
              </div>
            </div>
          )}

          {isInvite && activePost && (
            <div className="jr-field">
              <label htmlFor="jr-agreed-wage">Mức lương đề xuất (VNĐ)</label>
              <input
                id="jr-agreed-wage"
                type="number"
                min={0}
                value={agreedWage}
                onChange={(e) => setAgreedWage(e.target.value)}
                placeholder="Để trống nếu theo lương bài đăng"
              />
            </div>
          )}

          {activePost && (
            <div className="jr-field">
              <label htmlFor="jr-message">
                {isInvite ? "Lời nhắn mời nhận việc" : "Lời nhắn tới nhà tuyển dụng"}
              </label>
              <textarea
                id="jr-message"
                rows={3}
                maxLength={500}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  isInvite
                    ? "Ví dụ: Anh thấy hồ sơ em rất phù hợp ca tối nay..."
                    : "Ví dụ: Em có xe máy riêng và từng phục vụ 6 tháng..."
                }
              />
            </div>
          )}

          {errorMsg && <div className="jr-modal-error">{errorMsg}</div>}

          <div className="jr-modal-footer">
            <button
              type="button"
              className="jr-btn-secondary"
              disabled={submitting}
              onClick={onClose}
            >
              Hủy
            </button>
            {activePost && (
              <button
                type="submit"
                className="jr-btn-primary"
                disabled={submitting || loadingPosts}
              >
                {submitting
                  ? "Đang gửi..."
                  : isInvite
                    ? "Gửi lời mời ngay"
                    : "Gửi đơn ứng tuyển"}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
