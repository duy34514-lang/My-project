import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import CameraProofModal from "../components/CameraProofModal.jsx";
import { useAuth } from "../context/auth-context.js";
import { apiFetch, apiUrl, parseApiError } from "../lib/api.js";
import "../styles/invites.css";
import "../styles/applied-jobs.css";

const MINI_PIN = L.divIcon({
  className: "ap-pin-marker",
  html: '<div class="ap-pin-dot"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

function ShiftMiniMap({ lat, lng }) {
  const hostRef = useRef(null);

  useEffect(() => {
    if (!hostRef.current || lat == null || lng == null) return undefined;
    const map = L.map(hostRef.current, {
      center: [lat, lng],
      zoom: 15,
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
    }).addTo(map);
    L.marker([lat, lng], { icon: MINI_PIN }).addTo(map);
    L.circle([lat, lng], {
      radius: 200,
      color: "#2563eb",
      weight: 1.5,
      fillColor: "#60a5fa",
      fillOpacity: 0.22,
    }).addTo(map);

    const timer = setTimeout(() => map.invalidateSize(), 60);
    return () => {
      clearTimeout(timer);
      map.remove();
    };
  }, [lat, lng]);

  return <div ref={hostRef} className="ap-mini-map"></div>;
}

function formatDateTimeShort(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${time} • ${d.toLocaleDateString("vi-VN")}`;
}

function getStepIndex(item) {
  const hist = item.history;
  if (hist?.status === "completed") return 3;
  if (hist?.checkin_at) return 2;
  if (item.status === "moving") return 1;
  return 0;
}

function computeEstimatedBreakdown(item) {
  const post = item?.post || {};
  const hist = item?.history || null;
  const rate =
    item?.agreed_wage != null
      ? Number(item.agreed_wage)
      : post.wage_amount != null
        ? Number(post.wage_amount)
        : null;
  const isHourly = post.wage_unit === "hour";

  let hours = post.shift_hours != null ? Number(post.shift_hours) : null;
  if (hours == null && post.start_time && post.end_time) {
    const diffMs =
      new Date(post.end_time).getTime() - new Date(post.start_time).getTime();
    if (Number.isFinite(diffMs) && diffMs > 0) {
      hours = Math.round((diffMs / 3_600_000) * 100) / 100;
    }
  }

  const baseTotal =
    rate == null
      ? null
      : isHourly && hours != null && hours > 0
        ? Math.round(rate * hours)
        : rate;
  const urgentBonus = post.is_urgent ? Number(post.urgent_bonus || 0) : 0;
  const totalPay =
    hist?.final_payout != null
      ? Number(hist.final_payout)
      : baseTotal != null
        ? baseTotal + urgentBonus
        : null;
  const backupBonusIncluded =
    hist?.final_payout != null && baseTotal != null
      ? Math.max(0, Number(hist.final_payout) - (baseTotal + urgentBonus))
      : 0;

  return {
    rate,
    isHourly,
    hours,
    baseTotal,
    urgentBonus,
    backupBonusIncluded,
    totalPay,
  };
}

function ShiftProofBox({
  kind,
  item,
  canCapture,
  isHirer,
  confirming,
  onCapture,
  onConfirm,
  onZoom,
}) {
  const isCheckin = kind === "checkin";
  const hist = item.history;
  const title = isCheckin ? "Check-in vào ca" : "Check-out kết thúc ca";
  const timeLabel = isCheckin ? "Bắt đầu" : "Kết thúc";
  const timestamp = isCheckin ? hist?.checkin_at : hist?.checkout_at;
  const imgUrl = isCheckin ? hist?.checkin_img_url : hist?.checkout_img_url;
  const gpsStatus = isCheckin
    ? hist?.checkin_gps_status
    : hist?.checkout_gps_status;
  const distM = isCheckin
    ? hist?.checkin_distance_m
    : hist?.checkout_distance_m;
  const lat = isCheckin ? hist?.checkin_lat : hist?.checkout_lat;
  const lng = isCheckin ? hist?.checkin_lng : hist?.checkout_lng;
  const confirmedAt = isCheckin
    ? hist?.checkin_confirmed_at
    : hist?.checkout_confirmed_at;

  if (canCapture) {
    return (
      <button
        type="button"
        className="ap-proof-tile clickable-box"
        onClick={onCapture}
      >
        <div className="ap-proof-head">
          <span className="ap-proof-title">{title}</span>
        </div>
        <div className="ap-proof-cta-center">
          <i className="bi bi-camera-fill"></i>
          <span className="ap-proof-cta-main">
            {isCheckin
              ? "Bấm vào đây để chụp ảnh Check-in trực tiếp"
              : "Bấm vào đây để chụp ảnh Check-out (proof_img2)"}
          </span>
          <span className="ap-proof-cta-sub">
            {isCheckin
              ? "Mở Camera trực tiếp kèm GPS & thời gian thực"
              : "Chụp ảnh trực tiếp kèm GPS để kết thúc ca"}
          </span>
        </div>
      </button>
    );
  }

  const canHirerConfirm =
    isHirer &&
    Boolean(timestamp) &&
    !confirmedAt &&
    (!isCheckin || hist?.status !== "abandoned");

  return (
    <div className={`ap-proof-tile ${!isCheckin && !imgUrl ? "locked-box" : ""}`}>
      <div className="ap-proof-head">
        <span className="ap-proof-title">{title}</span>
        {confirmedAt ? (
          <span className="ap-verified-tag">✓ Đã xác thực</span>
        ) : timestamp ? (
          <span className="ap-pending-confirm-tag">Chờ xác nhận</span>
        ) : null}
      </div>

      {imgUrl ? (
        <div className="ap-proof-content">
          <button
            type="button"
            className="ap-thumb-btn"
            aria-label={`Phóng to ảnh ${title}`}
            onClick={() => onZoom(apiUrl(`/uploads/${imgUrl}`), title)}
          >
            <img
              className="ap-proof-thumb"
              src={apiUrl(`/uploads/${imgUrl}`)}
              alt={`Ảnh ${title}`}
            />
          </button>

          <div className="ap-proof-meta">
            <span>
              {timeLabel}: <strong>{formatDateTimeShort(timestamp)}</strong>
            </span>
            {gpsStatus === "valid" && (
              <span className="ap-gps-tag valid">
                <i className="bi bi-geo-alt"></i>
                <span>GPS hợp lệ (Cách {distM}m)</span>
              </span>
            )}
            {gpsStatus === "out_of_range" && (
              <span className="ap-gps-tag warning">
                <i className="bi bi-geo-alt"></i>
                <span>GPS lệch {distM}m (&gt; 200m)</span>
              </span>
            )}
            {gpsStatus === "no_post_coords" && (
              <span className="ap-gps-tag neutral">
                <i className="bi bi-geo-alt"></i>
                <span>Đã ghi nhận GPS</span>
              </span>
            )}
            {lat != null && lng != null && (
              <span className="ap-coords-text">
                Lat {Number(lat).toFixed(6)} | Lng {Number(lng).toFixed(6)}
              </span>
            )}
            {canHirerConfirm && (
              <button
                type="button"
                className="ap-confirm-btn"
                disabled={confirming}
                onClick={onConfirm}
              >
                {confirming
                  ? "Đang xác nhận..."
                  : isCheckin
                    ? "Xác nhận check-in"
                    : "Xác nhận check-out"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="ap-proof-cta-sub">
          {isCheckin
            ? "Đang chờ người làm Check-in vào ca."
            : isHirer
              ? "Đang chờ người làm hoàn thành Check-out."
              : "Chụp Check-in vào ca trước để mở khóa Check-out."}
        </p>
      )}
    </div>
  );
}

const SCOPE_BY_TAB = {
  working: "applied_working",
  upcoming: "applied_upcoming",
  standby: "applied_standby",
  hiring: "applied_hiring",
};

export default function AppliedJobsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user: currentUser } = useAuth();

  const rawTab = searchParams.get("tab");
  const activeTab = SCOPE_BY_TAB[rawTab] ? rawTab : "working";
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    active_working_count: 0,
    upcoming_accepted_count: 0,
    standby_count: 0,
    hiring_active_count: 0,
  });
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState(null);

  const [cameraModal, setCameraModal] = useState(null);
  const [proofLightbox, setProofLightbox] = useState(null);
  const [confirmingKey, setConfirmingKey] = useState("");
  const [releasingId, setReleasingId] = useState(null);
  const [disputeTarget, setDisputeTarget] = useState(null);
  const [disputeText, setDisputeText] = useState("");
  const [disputeError, setDisputeError] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);

  const [promoteTarget, setPromoteTarget] = useState(null);
  const [promoteBonus, setPromoteBonus] = useState("50000");
  const [promoteError, setPromoteError] = useState("");
  const [promoting, setPromoting] = useState(false);

  useEffect(() => {
    if (!proofLightbox) return undefined;
    const handleEsc = (e) => {
      if (e.key === "Escape") setProofLightbox(null);
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [proofLightbox]);

  const loadTab = useCallback(async (tabKey) => {
    const scope = SCOPE_BY_TAB[tabKey] || "applied_working";
    const [listRes, sumRes] = await Promise.all([
      apiFetch(`/api/job-requests?scope=${scope}`),
      apiFetch("/api/job-requests/summary"),
    ]);
    if (!listRes.ok) {
      throw new Error(await parseApiError(listRes, "Không tải được ca làm việc"));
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
    loadTab(activeTab)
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
  }, [activeTab, loadTab]);

  // If landing on Working tab with 0 items while Upcoming has items, switch automatically on initial empty state? Keep explicit tab control predictable for user.
  const handleTabChange = (nextTab) => {
    if (nextTab === activeTab) return;
    setLoading(true);
    setBanner(null);
    setSearchParams({ tab: nextTab }, { replace: true });
  };

  const handleMarkMoving = async (item) => {
    setBanner(null);
    try {
      const res = await apiFetch(`/api/job-requests/${item.id}/moving`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không cập nhật được trạng thái"));
      }
      const updated = await res.json();
      setItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)));
      setBanner({
        type: "success",
        text: "Đã cập nhật trạng thái Đang di chuyển. Bấm vào ô Check-in vào ca khi tới nơi!",
      });
    } catch (err) {
      setBanner({ type: "error", text: err.message || "Thao tác thất bại" });
    }
  };

  const handleAbandonShift = async (item) => {
    if (
      !window.confirm(
        "Bạn chắc chắn muốn Bỏ ca khẩn cấp? Suất làm việc sẽ bị hủy và ghi nhận vào lịch sử."
      )
    ) {
      return;
    }
    setBanner(null);
    try {
      const res = await apiFetch(`/api/job-requests/${item.id}/abandon`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không thể bỏ ca"));
      }
      window.dispatchEvent(new Event("job-requests-updated"));
      const refreshed = await loadTab(activeTab);
      setItems(refreshed.listData);
      if (refreshed.sumData) setSummary(refreshed.sumData);
      setBanner({ type: "success", text: "Đã ghi nhận bỏ ca khẩn cấp." });
    } catch (err) {
      setBanner({ type: "error", text: err.message || "Thao tác thất bại" });
    }
  };

  const handleDisputeSubmit = async (e) => {
    e.preventDefault();
    if (!disputeTarget || submittingAction) return;
    const trimmed = disputeText.trim();
    if (trimmed.length < 5) {
      setDisputeError("Vui lòng mô tả sự cố ít nhất 5 ký tự.");
      return;
    }

    setSubmittingAction(true);
    setDisputeError("");
    try {
      const res = await apiFetch(`/api/job-requests/${disputeTarget.id}/dispute`, {
        method: "POST",
        body: JSON.stringify({ description_proof: trimmed }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không gửi được khiếu nại"));
      }
      setDisputeTarget(null);
      setDisputeText("");
      const refreshed = await loadTab(activeTab);
      setItems(refreshed.listData);
      if (refreshed.sumData) setSummary(refreshed.sumData);
      setBanner({
        type: "success",
        text: "Đã gửi khiếu nại sự cố (Dispute). Hệ thống đã khóa ca để xử lý.",
      });
    } catch (err) {
      setDisputeError(err.message || "Gửi khiếu nại thất bại");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleProofSubmitted = async (updatedItem) => {
    const kind = cameraModal?.kind;
    setCameraModal(null);

    if (kind === "checkout") {
      window.dispatchEvent(new Event("job-requests-updated"));
      navigate("/history");
      return;
    }

    if (kind === "checkin" && activeTab === "upcoming") {
      setSearchParams({ tab: "working" }, { replace: true });
      setLoading(true);
    } else {
      const refreshed = await loadTab(activeTab);
      setItems(refreshed.listData);
      if (refreshed.sumData) setSummary(refreshed.sumData);
    }

    setBanner({
      type: "success",
      text:
        updatedItem.history?.checkin_gps_status === "out_of_range"
          ? `Đã Check-in (cảnh báo GPS lệch ${updatedItem.history.checkin_distance_m}m > 200m).`
          : "Đã xác thực Check-in vào ca thành công!",
    });
  };

  const handleReleasePayout = async (item) => {
    if (releasingId) return;
    if (
      !window.confirm(
        "Xác nhận giải ngân sớm tiền công cho người làm và chuyển ca này vào Lịch sử làm việc?"
      )
    ) {
      return;
    }
    setReleasingId(item.id);
    setBanner(null);
    try {
      const res = await apiFetch(`/api/job-requests/${item.id}/release-payout`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(
          await parseApiError(res, "Không thể xác nhận giải ngân")
        );
      }
      window.dispatchEvent(new Event("job-requests-updated"));
      navigate("/history");
    } catch (err) {
      setBanner({ type: "error", text: err.message || "Giải ngân thất bại" });
    } finally {
      setReleasingId(null);
    }
  };

  const handleConfirmProof = async (item, kind) => {
    const key = `${item.id}-${kind}`;
    if (confirmingKey) return;
    setConfirmingKey(key);
    setBanner(null);
    try {
      const endpoint =
        kind === "checkin"
          ? `/api/job-requests/${item.id}/confirm-checkin`
          : `/api/job-requests/${item.id}/confirm-checkout`;
      const res = await apiFetch(endpoint, { method: "POST" });
      if (!res.ok) {
        throw new Error(
          await parseApiError(res, "Không thể xác nhận bằng chứng")
        );
      }
      const updated = await res.json();
      setItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)));
      setBanner({
        type: "success",
        text:
          kind === "checkin"
            ? "Đã xác nhận ảnh Check-in của người làm."
            : "Đã xác nhận ảnh Check-out hoàn thành ca.",
      });
    } catch (err) {
      setBanner({ type: "error", text: err.message || "Xác nhận thất bại" });
    } finally {
      setConfirmingKey("");
    }
  };

  const handleOpenPromote = (item) => {
    setPromoteTarget(item);
    setPromoteBonus("50000");
    setPromoteError("");
  };

  const handleSubmitPromote = async (e) => {
    e.preventDefault();
    if (!promoteTarget || promoting) return;
    setPromoteError("");

    const trimmed = String(promoteBonus).trim();
    const parsed = trimmed === "" ? 0 : Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 50_000_000) {
      setPromoteError(
        "Tiền hỗ trợ suất dự phòng phải là số nguyên từ 0đ đến 50.000.000đ."
      );
      return;
    }

    setPromoting(true);
    try {
      const res = await apiFetch(
        `/api/job-requests/${promoteTarget.id}/promote-main`,
        {
          method: "POST",
          body: JSON.stringify({ backup_bonus: parsed }),
        }
      );
      if (!res.ok) {
        throw new Error(
          await parseApiError(res, "Không chuyển được sang làm chính thức")
        );
      }
      const updated = await res.json();
      setPromoteTarget(null);
      window.dispatchEvent(new Event("job-requests-updated"));
      const refreshed = await loadTab(activeTab);
      setItems(refreshed.listData);
      if (refreshed.sumData) setSummary(refreshed.sumData);
      const nextRemaining = Math.max(
        0,
        (updated.post?.max_workers || 1) -
          (updated.post?.accepted_workers_count || 0)
      );
      setBanner({
        type: "success",
        text: `Đã chuyển ${updated.worker?.username} sang làm chính thức (còn trống: ${nextRemaining}/${updated.post?.max_workers || 1}) và đóng băng bảo lãnh ${Number(
          updated.history?.final_payout || 0
        ).toLocaleString("vi-VN")}đ.`,
      });
    } catch (err) {
      setPromoteError(
        err.message || "Không chuyển được ứng viên sang làm chính thức"
      );
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div className="ap-page">
      <div className="ap-breadcrumb">
        <Link to="/">Trang chủ</Link> / Công việc đang Ứng/Tuyển
      </div>

      <div>
        <h1 className="ap-title">Công việc đang Ứng/Tuyển</h1>
        <p className="ap-sub">
          Cập nhật tiến độ, bấm trực tiếp vào ô Check-in hoặc Check-out để chụp
          ảnh xác thực &amp; GPS cho ca làm việc của bạn
        </p>
      </div>

      <div className="ap-tabs" role="tablist">
        <button
          type="button"
          className={`ap-tab ${activeTab === "working" ? "active" : ""}`}
          onClick={() => handleTabChange("working")}
        >
          <i className="bi bi-lightning-charge-fill"></i>
          <span>Đang làm việc ({summary.active_working_count})</span>
        </button>

        <button
          type="button"
          className={`ap-tab ${activeTab === "upcoming" ? "active" : ""}`}
          onClick={() => handleTabChange("upcoming")}
        >
          <i className="bi bi-hourglass-split"></i>
          <span>Sắp tới ({summary.upcoming_accepted_count})</span>
        </button>

        <button
          type="button"
          className={`ap-tab ${activeTab === "standby" ? "active" : ""}`}
          onClick={() => handleTabChange("standby")}
        >
          <i className="bi bi-shield-check"></i>
          <span>Suất dự phòng ({summary.standby_count})</span>
        </button>

        <button
          type="button"
          className={`ap-tab ${activeTab === "hiring" ? "active" : ""}`}
          onClick={() => handleTabChange("hiring")}
        >
          <i className="bi bi-briefcase-fill"></i>
          <span>Tin tôi đang tuyển ({summary.hiring_active_count})</span>
        </button>
      </div>

      {banner && (
        <div className={`ap-banner ${banner.type}`} role="status">
          {banner.text}
        </div>
      )}

      {loading ? (
        <section className="ap-card">
          <p className="ap-sub">Đang tải danh sách ca làm việc...</p>
        </section>
      ) : items.length === 0 ? (
        <section className="ap-card">
          <p className="ap-sub">
            Chưa có công việc nào trong mục này.{" "}
            <Link to="/invites">Kiểm tra mục Lời mời</Link> hoặc{" "}
            <Link to="/">ứng tuyển trên Bảng tin</Link>.
          </p>
        </section>
      ) : (
        <div className="ap-list">
          {items.map((item) => {
            const isWorker =
              currentUser && Number(currentUser.id) === Number(item.worker_id);
            const isHirer =
              currentUser && Number(currentUser.id) === Number(item.hirer_id);
            const partner = isWorker ? item.hirer : item.worker;
            const hist = item.history;
            const stepIdx = getStepIndex(item);
            const isWorkingRow = hist?.status === "working";
            const canCheckin =
              isWorker &&
              item.slot_type === "main" &&
              isWorkingRow &&
              !hist?.checkin_at;
            const canCheckout =
              isWorker &&
              item.slot_type === "main" &&
              isWorkingRow &&
              Boolean(hist?.checkin_at) &&
              !hist?.checkout_at;

            const {
              rate,
              isHourly,
              hours,
              baseTotal,
              urgentBonus: bonus,
              backupBonusIncluded,
              totalPay,
            } = computeEstimatedBreakdown(item);
            const maxWorkers = Number(item.post?.max_workers || 1);
            const mainTaken = Number(item.post?.accepted_workers_count || 0);
            const remainingMainSlots = Math.max(0, maxWorkers - mainTaken);
            const maxBackup = Number(item.post?.backup_slots || 0);
            const backupTaken = Number(item.post?.standby_workers_count || 0);
            const remainingBackupSlots = Math.max(0, maxBackup - backupTaken);

            return (
              <article key={item.id} className="ap-card">
                <div className="ap-card-header">
                  <div>
                    <h3 className="ap-job-title">{item.post?.title}</h3>
                    <div className="ap-partner-row">
                      <button
                        type="button"
                        className="ap-partner-link"
                        onClick={() => navigate(`/users/${partner.id}`)}
                      >
                        {partner.username}
                      </button>
                      <span>• {isWorker ? "Người tuyển" : "Ứng viên nhận ca"}</span>
                      <button
                        type="button"
                        className="ap-contact-btn"
                        onClick={() =>
                          navigate(
                            `/chat?userId=${partner.id}${
                              item.post?.id ? `&postId=${item.post.id}` : ""
                            }`
                          )
                        }
                      >
                        <i className="bi bi-chat-dots"></i> Nhắn tin
                      </button>
                      {partner.phone_number && (
                        <a
                          href={`tel:${partner.phone_number}`}
                          className="ap-contact-btn"
                        >
                          <i className="bi bi-telephone"></i>{" "}
                          {partner.phone_number}
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="ap-badges">
                    <span
                      className={`ap-pill ${
                        hist?.status === "completed"
                          ? "completed"
                          : hist?.status === "disputed" ||
                              hist?.status === "abandoned"
                            ? "danger"
                            : hist?.checkin_at
                              ? "working"
                              : "upcoming"
                      }`}
                    >
                      {hist?.status === "completed"
                        ? "Hoàn thành (completed)"
                        : hist?.status === "disputed"
                          ? "Đang khiếu nại (disputed)"
                          : hist?.status === "abandoned"
                            ? "Đã bỏ ca (abandoned)"
                            : item.status === "standby"
                              ? "Suất dự phòng (standby)"
                              : hist?.checkin_at
                                ? "Đang làm việc (working)"
                                : item.status === "moving"
                                  ? "Đang di chuyển (moving)"
                                  : "Sắp tới (accepted)"}
                    </span>

                    <span className="ap-pill slot">
                      {item.slot_type === "backup"
                        ? "Suất dự phòng (backup)"
                        : "Suất chính thức (main)"}
                    </span>

                    {item.post?.is_guaranteed && totalPay != null && (
                      <span className="ap-pill guarantee">
                        <i className="bi bi-shield-check"></i> Đã bảo lãnh:{" "}
                        {Number(totalPay).toLocaleString("vi-VN")}đ
                      </span>
                    )}
                  </div>
                </div>

                {item.slot_type === "main" && (
                  <>
                    <div className="ap-stepper">
                      {[
                        { label: "Đã nhận việc", sub: "(accepted)" },
                        { label: "Đang di chuyển", sub: "(moving)" },
                        { label: "Đang làm việc", sub: "(working)" },
                        { label: "Hoàn thành & Giải ngân", sub: "(completed)" },
                      ].map((st, idx) => (
                        <div
                          key={st.label}
                          className={`ap-step ${
                            idx < stepIdx
                              ? "done"
                              : idx === stepIdx
                                ? "current"
                                : ""
                          }`}
                        >
                          <span className="ap-step-dot">
                            {idx < stepIdx ? (
                              <i className="bi bi-check"></i>
                            ) : (
                              idx + 1
                            )}
                          </span>
                          <span className="ap-step-label">{st.label}</span>
                          <span className="ap-step-sub">{st.sub}</span>
                        </div>
                      ))}
                    </div>

                    <div className="ap-body-grid">
                      {/* 2 ô Check-in & Check-out xếp dọc to rõ nét */}
                      <div className="ap-proof-grid">
                        <ShiftProofBox
                          kind="checkin"
                          item={item}
                          canCapture={canCheckin}
                          isHirer={Boolean(isHirer)}
                          confirming={confirmingKey === `${item.id}-checkin`}
                          onCapture={() =>
                            setCameraModal({ item, kind: "checkin" })
                          }
                          onConfirm={() => handleConfirmProof(item, "checkin")}
                          onZoom={(src, alt) => setProofLightbox({ src, alt })}
                        />

                        <ShiftProofBox
                          kind="checkout"
                          item={item}
                          canCapture={canCheckout}
                          isHirer={Boolean(isHirer)}
                          confirming={confirmingKey === `${item.id}-checkout`}
                          onCapture={() =>
                            setCameraModal({ item, kind: "checkout" })
                          }
                          onConfirm={() => handleConfirmProof(item, "checkout")}
                          onZoom={(src, alt) => setProofLightbox({ src, alt })}
                        />
                      </div>

                      {/* Cột phải: Bản đồ vùng hợp lệ + Tiền công dự kiến */}
                      <div className="ap-right-stack">
                        {item.post?.lat != null && item.post?.lng != null && (
                          <div className="ap-map-card">
                            <ShiftMiniMap
                              lat={item.post.lat}
                              lng={item.post.lng}
                            />
                            <div className="ap-map-footer">
                              <strong>Vùng check-in hợp lệ (200m)</strong>
                              <span>{item.post.work_address || "Vị trí làm việc"}</span>
                            </div>
                          </div>
                        )}

                        <div className="ap-payout-card">
                          <div className="ap-payout-top">
                            <span className="ap-payout-label">
                              Tổng thực nhận dự kiến:
                            </span>
                            <span className="ap-payout-val">
                              {totalPay != null
                                ? `${Number(totalPay).toLocaleString("vi-VN")}đ`
                                : "Thỏa thuận"}
                            </span>
                          </div>
                          {rate != null && (
                            <p className="ap-payout-sub">
                              {isHourly && hours > 0
                                ? `${Number(rate).toLocaleString("vi-VN")}đ/giờ × ${hours} giờ = ${Number(baseTotal).toLocaleString("vi-VN")}đ`
                                : `${Number(rate).toLocaleString("vi-VN")}đ lương`}
                              {bonus > 0
                                ? ` + ${Number(bonus).toLocaleString("vi-VN")}đ thưởng gấp`
                                : ""}
                              {backupBonusIncluded > 0
                                ? ` + ${Number(backupBonusIncluded).toLocaleString("vi-VN")}đ phụ cấp dự phòng`
                                : ""}
                            </p>
                          )}
                          <p className="ap-payout-sub">
                            Tự động giải ngân: Sau 24h kể từ lúc Check-out
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {item.slot_type === "backup" && item.status === "standby" && (
                  <div className="ap-standby-box">
                    <div className="ap-standby-info">
                      <span className="ap-standby-title">
                        <i className="bi bi-shield-check"></i>
                        {isHirer
                          ? "Ứng viên đang ở Suất dự phòng (standby)"
                          : "Bạn đang giữ Suất dự phòng (standby)"}
                      </span>
                      <span>
                        Chính thức còn trống:{" "}
                        <strong>
                          {remainingMainSlots}/{maxWorkers}
                        </strong>{" "}
                        người • Dự phòng còn trống:{" "}
                        <strong>
                          {remainingBackupSlots}/{maxBackup}
                        </strong>{" "}
                        suất
                      </span>
                      <span>
                        Thu nhập cơ bản dự kiến:{" "}
                        <strong>
                          {totalPay != null
                            ? `${Number(totalPay).toLocaleString("vi-VN")}đ`
                            : "Thỏa thuận"}
                        </strong>
                        {rate != null && isHourly && hours > 0
                          ? ` (${Number(rate).toLocaleString("vi-VN")}đ/giờ × ${hours} giờ${
                              bonus > 0
                                ? ` + ${Number(bonus).toLocaleString("vi-VN")}đ thưởng gấp`
                                : ""
                            })`
                          : ""}
                      </span>
                    </div>

                    {isHirer && (
                      <div className="ap-standby-actions">
                        <button
                          type="button"
                          className="ap-promote-btn"
                          disabled={remainingMainSlots <= 0}
                          onClick={() => handleOpenPromote(item)}
                        >
                          <i className="bi bi-arrow-up-right-circle-fill"></i>
                          <span>Chuyển sang làm chính thức</span>
                        </button>
                        {remainingMainSlots <= 0 && (
                          <span className="ap-proof-cta-sub">
                            Bài đã đủ {maxWorkers}/{maxWorkers} người chính thức
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="ap-card-footer">
                  <div className="ap-footer-left">
                    {hist && !hist.dispute && (
                      <button
                        type="button"
                        className="ap-dispute-btn"
                        onClick={() => {
                          setDisputeError("");
                          setDisputeText("");
                          setDisputeTarget(item);
                        }}
                      >
                        <i className="bi bi-exclamation-triangle"></i>
                        <span>Khiếu nại sự cố (Dispute)</span>
                      </button>
                    )}

                    {hist?.dispute && (
                      <span className="ap-pill danger">
                        Đã gửi khiếu nại: {hist.dispute.description_proof}
                      </span>
                    )}

                    {isWorker && isWorkingRow && (
                      <button
                        type="button"
                        className="ap-abandon-btn"
                        onClick={() => handleAbandonShift(item)}
                      >
                        Bỏ ca khẩn cấp
                      </button>
                    )}
                  </div>

                  {isWorker &&
                    item.slot_type === "main" &&
                    item.status === "accepted" &&
                    isWorkingRow &&
                    !hist?.checkin_at && (
                      <button
                        type="button"
                        className="ap-move-btn"
                        onClick={() => handleMarkMoving(item)}
                      >
                        <i className="bi bi-sign-turn-right"></i>
                        <span>Bắt đầu di chuyển</span>
                      </button>
                    )}

                  {isHirer &&
                    hist?.status === "completed" &&
                    !hist?.released_at && (
                      <button
                        type="button"
                        className="ap-release-btn"
                        disabled={releasingId === item.id}
                        onClick={() => handleReleasePayout(item)}
                      >
                        <i className="bi bi-cash-coin"></i>
                        <span>
                          {releasingId === item.id
                            ? "Đang giải ngân..."
                            : "Xác nhận giải ngân"}
                        </span>
                      </button>
                    )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {cameraModal && (
        <CameraProofModal
          requestItem={cameraModal.item}
          kind={cameraModal.kind}
          onClose={() => setCameraModal(null)}
          onSubmitted={handleProofSubmitted}
        />
      )}

      {disputeTarget && (
        <div
          className="jr-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingAction) {
              setDisputeTarget(null);
            }
          }}
        >
          <div className="jr-modal-card">
            <div className="jr-modal-header">
              <h3>Khiếu nại sự cố (Dispute)</h3>
              <button
                type="button"
                className="jr-modal-close"
                disabled={submittingAction}
                onClick={() => setDisputeTarget(null)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <form onSubmit={handleDisputeSubmit} className="jr-modal-body">
              <div className="jr-field">
                <label htmlFor="dispute-desc">
                  Mô tả sự cố thực tế tại ca làm việc
                </label>
                <textarea
                  id="dispute-desc"
                  rows={4}
                  maxLength={2000}
                  value={disputeText}
                  onChange={(e) => setDisputeText(e.target.value)}
                  placeholder="Ví dụ: Chủ quán hủy ca sát giờ / Người làm không đến đúng thỏa thuận..."
                  required
                />
              </div>
              {disputeError && <div className="jr-modal-error">{disputeError}</div>}
              <div className="jr-modal-footer">
                <button
                  type="button"
                  className="jr-btn-secondary"
                  disabled={submittingAction}
                  onClick={() => setDisputeTarget(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="jr-btn-primary"
                  disabled={submittingAction}
                >
                  {submittingAction ? "Đang gửi..." : "Gửi khiếu nại"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {promoteTarget && (
        <div
          className="jr-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !promoting) {
              setPromoteTarget(null);
            }
          }}
        >
          <div className="jr-modal-card">
            <div className="jr-modal-header">
              <h3>Chuyển sang làm chính thức</h3>
              <button
                type="button"
                className="jr-modal-close"
                disabled={promoting}
                onClick={() => setPromoteTarget(null)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <form onSubmit={handleSubmitPromote} className="jr-modal-body">
              {(() => {
                const bd = computeEstimatedBreakdown(promoteTarget);
                const maxW = Number(promoteTarget.post?.max_workers || 1);
                const remW = Math.max(
                  0,
                  maxW - Number(promoteTarget.post?.accepted_workers_count || 0)
                );
                const extraBonus = Math.max(0, Number(promoteBonus) || 0);
                const newTotal =
                  bd.baseTotal != null
                    ? bd.baseTotal + bd.urgentBonus + extraBonus
                    : extraBonus;

                return (
                  <div className="ap-promote-summary">
                    <div className="ap-promote-line">
                      <span>Ứng viên / Công việc:</span>
                      <strong>{promoteTarget.worker?.username}</strong>
                    </div>
                    <div className="ap-promote-line">
                      <span>Số chỗ chính thức còn trống:</span>
                      <strong>
                        {remW}/{maxW} → {Math.max(0, remW - 1)}/{maxW}
                      </strong>
                    </div>
                    <div className="ap-promote-line">
                      <span>Lương cơ bản:</span>
                      <strong>
                        {bd.baseTotal != null
                          ? bd.isHourly && bd.hours > 0
                            ? `${Number(bd.rate).toLocaleString("vi-VN")}đ/giờ × ${bd.hours} giờ = ${Number(bd.baseTotal).toLocaleString("vi-VN")}đ`
                            : `${Number(bd.baseTotal).toLocaleString("vi-VN")}đ`
                          : "Thỏa thuận"}
                      </strong>
                    </div>
                    {bd.urgentBonus > 0 && (
                      <div className="ap-promote-line">
                        <span>Thưởng gấp:</span>
                        <strong>
                          +{Number(bd.urgentBonus).toLocaleString("vi-VN")}đ
                        </strong>
                      </div>
                    )}
                    <div className="ap-promote-line">
                      <span>Tiền phụ cấp suất dự phòng:</span>
                      <strong>+{Number(extraBonus).toLocaleString("vi-VN")}đ</strong>
                    </div>
                    <div className="ap-promote-line ap-promote-total">
                      <span>Tổng thực nhận dự kiến:</span>
                      <span>{Number(newTotal).toLocaleString("vi-VN")}đ</span>
                    </div>
                  </div>
                );
              })()}

              <div className="jr-field">
                <label htmlFor="promote-bonus-input">
                  Tiền hỗ trợ suất dự phòng (VNĐ)
                </label>
                <div className="ap-bonus-presets">
                  {[0, 30000, 50000, 100000].map((val) => (
                    <button
                      key={val}
                      type="button"
                      className={`ap-bonus-chip ${
                        Number(promoteBonus || 0) === val ? "active" : ""
                      }`}
                      onClick={() => setPromoteBonus(String(val))}
                    >
                      +{val.toLocaleString("vi-VN")}đ
                    </button>
                  ))}
                </div>
                <input
                  id="promote-bonus-input"
                  type="number"
                  min={0}
                  max={50000000}
                  step={1000}
                  value={promoteBonus}
                  onChange={(e) => setPromoteBonus(e.target.value)}
                />
                <span className="ap-proof-cta-sub">
                  Hệ thống sẽ đóng băng tổng tiền công mới từ Số dư khả dụng của
                  bạn sang Tiền bảo lãnh.
                </span>
              </div>

              {promoteError && <div className="jr-modal-error">{promoteError}</div>}

              <div className="jr-modal-footer">
                <button
                  type="button"
                  className="jr-btn-secondary"
                  disabled={promoting}
                  onClick={() => setPromoteTarget(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="jr-btn-primary"
                  disabled={promoting}
                >
                  {promoting ? "Đang chuyển..." : "Xác nhận chuyển chính thức"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {proofLightbox && (
        <div
          className="ap-lightbox-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setProofLightbox(null)}
        >
          <button
            type="button"
            className="ap-lightbox-close"
            aria-label="Đóng ảnh"
            onClick={() => setProofLightbox(null)}
          >
            <i className="bi bi-x-lg"></i>
          </button>
          <img
            src={proofLightbox.src}
            alt={proofLightbox.alt}
            className="ap-lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
