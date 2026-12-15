import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/auth-context.js";
import { apiFetch, apiUrl, parseApiError } from "../lib/api.js";
import "../styles/invites.css";

function formatRelativeTime(iso) {
  if (!iso) return "";
  const created = new Date(iso);
  if (Number.isNaN(created.getTime())) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - created.getTime()) / 1000));
  if (diffSec < 60) return "Vừa xong";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  return `${days} ngày trước`;
}

function formatClock(date) {
  return date.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatShiftLine(startIso, endIso) {
  if (!startIso && !endIso) return "Thời gian linh hoạt";
  const s = startIso ? new Date(startIso) : null;
  const e = endIso ? new Date(endIso) : null;
  if (s && e && !Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
    const hrs = (e.getTime() - s.getTime()) / (1000 * 60 * 60);
    const hrsText =
      hrs > 0 ? ` (${Number.isInteger(hrs) ? hrs : hrs.toFixed(1)} tiếng)` : "";
    return `${formatClock(s)} - ${formatClock(e)} | ${s.toLocaleDateString(
      "vi-VN"
    )}${hrsText}`;
  }
  const single = s || e;
  return single && !Number.isNaN(single.getTime())
    ? `${formatClock(single)} | ${single.toLocaleDateString("vi-VN")}`
    : "Thời gian linh hoạt";
}

function formatWageText(item) {
  const base =
    item.agreed_wage != null ? item.agreed_wage : item.post?.wage_amount;
  if (base == null) return "Lương thỏa thuận";
  const unit = item.post?.wage_unit === "hour" ? "Giờ" : "Ca";
  let text = `${Number(base).toLocaleString("vi-VN")}đ / ${unit}`;
  if (item.post?.is_urgent && Number(item.post?.urgent_bonus || 0) > 0) {
    text += ` (+${Number(item.post.urgent_bonus).toLocaleString("vi-VN")}đ thưởng nóng)`;
  }
  return text;
}

const SCOPE_BY_TAB = {
  received_invites: "received_invites",
  received_applies: "received_applies",
  sent_applies: "sent_applies",
  history: "invites_history",
};

const HISTORY_STATUS_LABELS = {
  accepted: "Đã nhận việc (main)",
  moving: "Đang thực hiện ca",
  standby: "Suất dự phòng (backup)",
  cancelled: "Đã từ chối / hủy",
};

export default function InvitesPage() {
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();

  const [activeTab, setActiveTab] = useState("received_invites");
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    received_invites_pending: 0,
    received_applies_pending: 0,
    sent_applies_pending: 0,
  });
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const [typeFilter, setTypeFilter] = useState("all");
  const [slotFilter, setSlotFilter] = useState("all");
  const [searchText, setSearchText] = useState("");

  const fetchTabData = useCallback(async (tabKey) => {
    const scope = SCOPE_BY_TAB[tabKey] || "received_invites";
    const [listRes, sumRes] = await Promise.all([
      apiFetch(`/api/job-requests?scope=${scope}`),
      apiFetch("/api/job-requests/summary"),
    ]);
    if (!listRes.ok) {
      throw new Error(await parseApiError(listRes, "Không tải được danh sách"));
    }
    const listData = await listRes.json();
    const sumData = sumRes.ok ? await sumRes.json() : null;
    return {
      listData: Array.isArray(listData) ? listData : [],
      sumData,
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchTabData(activeTab)
      .then(({ listData, sumData }) => {
        if (!active) return;
        setItems(listData);
        if (sumData) setSummary(sumData);
      })
      .catch((err) => {
        if (active) {
          setBanner({ type: "error", text: err.message || "Lỗi tải dữ liệu" });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, fetchTabData]);

  const handleTabChange = (nextTab) => {
    if (nextTab === activeTab) return;
    setLoading(true);
    setBanner(null);
    setActiveTab(nextTab);
  };

  const handleRespond = async (item, action, overrideSlot = null) => {
    if (busyId) return;
    setBusyId(item.id);
    setBanner(null);
    try {
      const res = await apiFetch(`/api/job-requests/${item.id}/respond`, {
        method: "POST",
        body: JSON.stringify({ action, slot_type: overrideSlot }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không xử lý được yêu cầu"));
      }
      const updated = await res.json();
      window.dispatchEvent(new Event("job-requests-updated"));

      const refreshed = await fetchTabData(activeTab);
      setItems(refreshed.listData);
      if (refreshed.sumData) setSummary(refreshed.sumData);

      if (action === "accept" && updated.status === "accepted") {
        const isHirerAccepting =
          currentUser && Number(currentUser.id) === Number(item.hirer_id);
        navigate(isHirerAccepting ? "/applied?tab=hiring" : "/applied?tab=upcoming");
        return;
      }

      setBanner({
        type: "success",
        text:
          action === "cancel"
            ? "Đã từ chối / hủy yêu cầu."
            : "Đã chuyển sang suất dự phòng (backup).",
      });
    } catch (err) {
      setBanner({ type: "error", text: err.message || "Thao tác thất bại" });
    } finally {
      setBusyId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter === "urgent" && !item.post?.is_urgent) return false;
      if (typeFilter === "guaranteed" && !item.post?.is_guaranteed) return false;
      if (slotFilter !== "all" && item.slot_type !== slotFilter) return false;
      if (!q) return true;
      return [
        item.post?.title,
        item.post?.work_address,
        item.hirer?.username,
        item.worker?.username,
        item.message,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [items, searchText, slotFilter, typeFilter]);

  return (
    <div className="inv-page">
      <div className="inv-breadcrumb">
        <Link to="/">Trang chủ</Link> / Lời mời &amp; Yêu cầu
      </div>

      <div>
        <h1 className="inv-title">Lời mời &amp; Yêu cầu công việc</h1>
        <p className="inv-sub">
          Bạn có {summary.received_invites_pending} lời mời nhận việc và{" "}
          {summary.received_applies_pending} ứng viên đang chờ phản hồi
        </p>
      </div>

      <div className="inv-toolbar">
        <div className="inv-tabs" role="tablist">
          <button
            type="button"
            className={`inv-tab ${activeTab === "received_invites" ? "active" : ""}`}
            onClick={() => handleTabChange("received_invites")}
          >
            <i className="bi bi-box-arrow-in-down"></i>
            <span>Lời mời nhận việc</span>
            <span className="inv-tab-count">
              {summary.received_invites_pending}
            </span>
          </button>

          <button
            type="button"
            className={`inv-tab ${activeTab === "received_applies" ? "active" : ""}`}
            onClick={() => handleTabChange("received_applies")}
          >
            <i className="bi bi-person-check"></i>
            <span>Ứng viên ứng tuyển</span>
            <span className="inv-tab-count">
              {summary.received_applies_pending}
            </span>
          </button>

          <button
            type="button"
            className={`inv-tab ${activeTab === "sent_applies" ? "active" : ""}`}
            onClick={() => handleTabChange("sent_applies")}
          >
            <i className="bi bi-upload"></i>
            <span>Đã ứng tuyển ({summary.sent_applies_pending})</span>
          </button>

          <button
            type="button"
            className={`inv-tab ${activeTab === "history" ? "active" : ""}`}
            onClick={() => handleTabChange("history")}
          >
            <i className="bi bi-clock-history"></i>
            <span>Lịch sử yêu cầu</span>
          </button>
        </div>

        <div className="inv-filters">
          <select
            className="inv-select"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Lọc loại tin"
          >
            <option value="all">Tất cả yêu cầu</option>
            <option value="urgent">Tuyển gấp</option>
            <option value="guaranteed">Đã bảo lãnh</option>
          </select>

          <select
            className="inv-select"
            value={slotFilter}
            onChange={(e) => setSlotFilter(e.target.value)}
            aria-label="Lọc vị trí"
          >
            <option value="all">Vị trí (Chính thức / Dự phòng)</option>
            <option value="main">Suất chính thức (main)</option>
            <option value="backup">Suất dự phòng (backup)</option>
          </select>

          <div className="inv-search">
            <i className="bi bi-search"></i>
            <input
              type="search"
              placeholder="Tìm trong lời mời..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
        </div>
      </div>

      {banner && (
        <div className={`inv-banner ${banner.type}`} role="status">
          {banner.text}
        </div>
      )}

      {loading ? (
        <section className="inv-card">
          <p className="inv-sub">Đang tải danh sách yêu cầu...</p>
        </section>
      ) : filteredItems.length === 0 ? (
        <section className="inv-card">
          <p className="inv-sub">Không có yêu cầu nào trong mục này.</p>
        </section>
      ) : (
        <div className="inv-list">
          {filteredItems.map((item) => {
            const partner =
              currentUser && Number(currentUser.id) === Number(item.hirer_id)
                ? item.worker
                : item.hirer;
            const isBackupSlot = item.slot_type === "backup";
            const partnerRoleLabel =
              currentUser && Number(currentUser.id) === Number(item.hirer_id)
                ? "Ứng viên"
                : "Người tuyển dụng";

            return (
              <article key={item.id} className="inv-card">
                <div className="inv-card-top">
                  <div className="inv-partner">
                    <button
                      type="button"
                      className="inv-partner-avatar-btn"
                      onClick={() => navigate(`/users/${partner.id}`)}
                    >
                      <div className="avatar">
                        {partner.avatar_url && (
                          <img
                            className="nav-avatar-img"
                            src={apiUrl(`/uploads/${partner.avatar_url}`)}
                            alt={partner.username}
                          />
                        )}
                      </div>
                    </button>

                    <div className="inv-partner-meta">
                      <div className="inv-partner-line">
                        <button
                          type="button"
                          className="inv-partner-name"
                          onClick={() => navigate(`/users/${partner.id}`)}
                        >
                          {partner.username}
                        </button>
                        <span>•</span>
                        <span className="inv-partner-rating">
                          <i className="bi bi-star-fill"></i>
                          {partner.avg_rating != null
                            ? partner.avg_rating.toFixed(1)
                            : "Mới"}{" "}
                          ({partner.trust_score}% Uy tín)
                        </span>
                      </div>
                      <div className="inv-partner-sub">
                        {partnerRoleLabel} • Gửi{" "}
                        {formatRelativeTime(item.created_at)}
                      </div>
                    </div>
                  </div>

                  <div className="inv-badges">
                    {item.post?.is_urgent && (
                      <span className="inv-badge urgent">
                        <i className="bi bi-fire"></i> TUYỂN GẤP
                      </span>
                    )}
                    {item.post?.is_guaranteed && (
                      <span className="inv-badge guaranteed">
                        <i className="bi bi-shield-check"></i> ĐÃ BẢO LÃNH
                      </span>
                    )}
                    <span
                      className={`inv-badge ${
                        isBackupSlot ? "slot-backup" : "slot-main"
                      }`}
                    >
                      {isBackupSlot
                        ? "Suất dự phòng (backup)"
                        : "Suất chính thức (main)"}
                    </span>
                    {activeTab === "history" && (
                      <span className="inv-badge status-muted">
                        {HISTORY_STATUS_LABELS[item.status] || item.status}
                      </span>
                    )}
                  </div>
                </div>

                <h3 className="inv-post-title">{item.post?.title}</h3>

                <div className="inv-meta-line">
                  <span className="inv-meta-item">
                    <i className="bi bi-clock"></i>
                    <span>
                      {formatShiftLine(
                        item.post?.start_time,
                        item.post?.end_time
                      )}
                    </span>
                  </span>
                  <span className="inv-meta-item">
                    <i className="bi bi-cash-coin"></i>
                    <span>{formatWageText(item)}</span>
                  </span>
                  {item.post?.work_address && (
                    <span className="inv-meta-item">
                      <i className="bi bi-geo-alt"></i>
                      <span>
                        {item.post.work_address}
                        {item.distance_km != null
                          ? ` (Cách bạn ${item.distance_km} km)`
                          : ""}
                      </span>
                    </span>
                  )}
                </div>

                <div className="inv-card-bottom">
                  <div className="inv-message-box">
                    <i className="bi bi-chat-quote"></i>
                    <span>
                      <strong>Lời nhắn:</strong>{" "}
                      {item.message || "Không kèm lời nhắn."}
                    </span>
                  </div>

                  <div className="inv-card-actions">
                    {activeTab === "received_invites" && (
                      <>
                        <button
                          type="button"
                          className="inv-btn-cancel"
                          disabled={busyId === item.id}
                          onClick={() => handleRespond(item, "cancel")}
                        >
                          Từ chối (Cancel)
                        </button>
                        <button
                          type="button"
                          className={
                            isBackupSlot
                              ? "inv-btn-accept-backup"
                              : "inv-btn-accept-main"
                          }
                          disabled={busyId === item.id}
                          onClick={() => handleRespond(item, "accept")}
                        >
                          <i className="bi bi-check2"></i>
                          <span>
                            {isBackupSlot
                              ? "Đồng ý dự phòng (Accept Backup)"
                              : "Đồng ý nhận việc (Accept)"}
                          </span>
                        </button>
                      </>
                    )}

                    {activeTab === "received_applies" && (
                      <>
                        <button
                          type="button"
                          className="inv-btn-cancel"
                          disabled={busyId === item.id}
                          onClick={() => handleRespond(item, "cancel")}
                        >
                          Từ chối (Cancel)
                        </button>
                        {item.post?.backup_slots > 0 && (
                          <button
                            type="button"
                            className="inv-btn-accept-backup"
                            disabled={busyId === item.id}
                            onClick={() =>
                              handleRespond(item, "accept", "backup")
                            }
                          >
                            <i className="bi bi-check2"></i>
                            <span>Nhận dự phòng</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="inv-btn-accept-main"
                          disabled={busyId === item.id}
                          onClick={() => handleRespond(item, "accept", "main")}
                        >
                          <i className="bi bi-check2"></i>
                          <span>Đồng ý nhận việc (Accept)</span>
                        </button>
                      </>
                    )}

                    {activeTab === "sent_applies" && (
                      <button
                        type="button"
                        className="inv-btn-cancel"
                        disabled={busyId === item.id}
                        onClick={() => handleRespond(item, "cancel")}
                      >
                        Rút đơn (Cancel)
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
