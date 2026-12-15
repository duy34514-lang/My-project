import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/auth-context.js";
import { useChat } from "../context/chat-context.js";
import { apiFetch, parseApiError } from "../lib/api.js";
import "../styles/wallet.css";

const VALID_TABS = new Set(["withdrawals", "disputes", "releases", "users", "posts"]);

function formatVnd(amount) {
  return `${Number(amount || 0).toLocaleString("vi-VN")}đ`;
}

function formatDateTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatPostType(postType) {
  if (postType === "hiring") return "Tuyển việc";
  if (postType === "seeking") return "Tìm việc";
  return "Chia sẻ";
}

export default function AdminPage() {
  const { user } = useAuth();
  const { subscribe } = useChat();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabFromUrl = searchParams.get("tab") || "withdrawals";
  const activeTab = VALID_TABS.has(tabFromUrl) ? tabFromUrl : "withdrawals";

  const setActiveTab = (nextTab) => {
    setSearchParams({ tab: nextTab }, { replace: true });
  };

  const [overview, setOverview] = useState(null);
  const [withdrawals, setWithdrawals] = useState([]);
  const [disputes, setDisputes] = useState([]);
  const [pendingReleases, setPendingReleases] = useState([]);

  const [adminUsers, setAdminUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState("all");

  const [adminPosts, setAdminPosts] = useState([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postSearch, setPostSearch] = useState("");
  const [postStatusFilter, setPostStatusFilter] = useState("all");
  const [postTypeFilter, setPostTypeFilter] = useState("all");

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [notice, setNotice] = useState("");

  // Reject Withdrawal Modal
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  // Resolve Dispute Modal
  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolution, setResolution] = useState("resolved_split");
  const [workerShareInput, setWorkerShareInput] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [resolveErr, setResolveErr] = useState("");

  // Close Post Moderation Modal
  const [closePostTarget, setClosePostTarget] = useState(null);
  const [closePostReason, setClosePostReason] = useState("");

  const notifyBadgeChanged = useCallback(() => {
    window.dispatchEvent(new CustomEvent("admin-queues-updated"));
  }, []);

  const loadAllAdminQueues = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, wRes, dRes, rRes] = await Promise.all([
        apiFetch("/api/admin/overview"),
        apiFetch("/api/admin/wallet/withdrawals"),
        apiFetch("/api/admin/wallet/disputes"),
        apiFetch("/api/admin/wallet/pending-releases"),
      ]);
      if (!ovRes.ok) {
        throw new Error(await parseApiError(ovRes, "Không tải được tổng quan quản trị"));
      }
      if (!wRes.ok) {
        throw new Error(await parseApiError(wRes, "Không tải được danh sách rút tiền"));
      }
      if (!dRes.ok) {
        throw new Error(await parseApiError(dRes, "Không tải được danh sách khiếu nại"));
      }
      if (!rRes.ok) {
        throw new Error(await parseApiError(rRes, "Không tải được danh sách giải ngân"));
      }
      const [ovData, wData, dData, rData] = await Promise.all([
        ovRes.json(),
        wRes.json(),
        dRes.json(),
        rRes.json(),
      ]);
      setOverview(ovData);
      setWithdrawals(Array.isArray(wData) ? wData : []);
      setDisputes(Array.isArray(dData) ? dData : []);
      setPendingReleases(Array.isArray(rData) ? rData : []);
      setErrorMsg("");
    } catch (err) {
      setErrorMsg(err.message || "Không tải được dữ liệu quản trị");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAdminUsers = useCallback(async () => {
    if (user?.role !== "admin") return;
    setLoadingUsers(true);
    try {
      const params = new URLSearchParams();
      if (userSearch.trim()) params.set("q", userSearch.trim());
      params.set("status", userStatusFilter);
      params.set("limit", "60");
      const res = await apiFetch(`/api/admin/users?${params.toString()}`);
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không tải được danh sách người dùng"));
      }
      const data = await res.json();
      setAdminUsers(Array.isArray(data) ? data : []);
      setErrorMsg("");
    } catch (err) {
      setErrorMsg(err.message || "Không tải được danh sách người dùng");
    } finally {
      setLoadingUsers(false);
    }
  }, [user?.role, userSearch, userStatusFilter]);

  const loadAdminPosts = useCallback(async () => {
    if (user?.role !== "admin") return;
    setLoadingPosts(true);
    try {
      const params = new URLSearchParams();
      if (postSearch.trim()) params.set("q", postSearch.trim());
      params.set("status", postStatusFilter);
      params.set("post_type", postTypeFilter);
      params.set("limit", "60");
      const res = await apiFetch(`/api/admin/posts?${params.toString()}`);
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không tải được danh sách bài đăng"));
      }
      const data = await res.json();
      setAdminPosts(Array.isArray(data) ? data : []);
      setErrorMsg("");
    } catch (err) {
      setErrorMsg(err.message || "Không tải được danh sách bài đăng");
    } finally {
      setLoadingPosts(false);
    }
  }, [postSearch, postStatusFilter, postTypeFilter, user?.role]);

  useEffect(() => {
    if (user?.role !== "admin") return undefined;
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadAllAdminQueues();
    });
    return () => {
      active = false;
    };
  }, [loadAllAdminQueues, user?.role]);

  useEffect(() => {
    if (user?.role !== "admin" || activeTab !== "users") return undefined;
    const timer = setTimeout(() => {
      loadAdminUsers();
    }, 180);
    return () => clearTimeout(timer);
  }, [activeTab, loadAdminUsers, user?.role]);

  useEffect(() => {
    if (user?.role !== "admin" || activeTab !== "posts") return undefined;
    const timer = setTimeout(() => {
      loadAdminPosts();
    }, 180);
    return () => clearTimeout(timer);
  }, [activeTab, loadAdminPosts, user?.role]);

  // Realtime auto-refresh when new withdrawal or dispute notification arrives
  useEffect(() => {
    if (user?.role !== "admin") return undefined;
    return subscribe((event) => {
      const evType = event?.notification?.event_type;
      if (
        event?.type === "notification" &&
        (evType === "withdraw_requested" || evType === "dispute_opened")
      ) {
        loadAllAdminQueues();
      }
    });
  }, [loadAllAdminQueues, subscribe, user?.role]);

  if (user?.role !== "admin") {
    return (
      <div className="wallet-banner-err">
        <span>Trang này chỉ dành cho Quản trị viên (Admin).</span>
      </div>
    );
  }

  const handleApproveWithdrawal = async (txId) => {
    if (busyId) return;
    setBusyId(`w-${txId}`);
    setErrorMsg("");
    try {
      const res = await apiFetch(`/api/admin/wallet/withdrawals/${txId}/approve`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không duyệt được lệnh rút tiền"));
      }
      setNotice("Đã duyệt lệnh rút tiền và khấu trừ số tiền tạm giữ.");
      await loadAllAdminQueues();
      notifyBadgeChanged();
    } catch (err) {
      setErrorMsg(err.message || "Lỗi duyệt lệnh rút tiền");
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectWithdrawal = async (e) => {
    e.preventDefault();
    if (!rejectTarget || busyId) return;
    setBusyId(`w-${rejectTarget.id}`);
    setErrorMsg("");
    try {
      const res = await apiFetch(
        `/api/admin/wallet/withdrawals/${rejectTarget.id}/reject`,
        {
          method: "POST",
          body: JSON.stringify({ reason: rejectReason.trim() || null }),
        }
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không từ chối được lệnh rút tiền"));
      }
      setRejectTarget(null);
      setRejectReason("");
      setNotice("Đã từ chối lệnh rút tiền và hoàn trả số dư khả dụng cho người dùng.");
      await loadAllAdminQueues();
      notifyBadgeChanged();
    } catch (err) {
      setErrorMsg(err.message || "Lỗi từ chối lệnh rút tiền");
    } finally {
      setBusyId(null);
    }
  };

  const openResolveModal = (disp) => {
    setResolveTarget(disp);
    setResolution("resolved_split");
    setWorkerShareInput(String(Math.floor((disp.escrow_amount || 0) / 2)));
    setDecisionNote("Phân xử công bằng theo minh chứng hai bên.");
    setResolveErr("");
  };

  const handleResolveDispute = async (e) => {
    e.preventDefault();
    if (!resolveTarget || busyId) return;
    setResolveErr("");

    const payload = {
      resolution,
      decision_note: decisionNote.trim(),
    };
    if (resolution === "resolved_split") {
      const parsed = Number(workerShareInput);
      if (
        !Number.isInteger(parsed) ||
        parsed < 1 ||
        parsed >= resolveTarget.escrow_amount
      ) {
        setResolveErr(
          `Số tiền trả người làm phải từ 1đ đến ${formatVnd(
            resolveTarget.escrow_amount - 1
          )}.`
        );
        return;
      }
      payload.worker_payout_amount = parsed;
    }

    setBusyId(`d-${resolveTarget.id}`);
    try {
      const res = await apiFetch(
        `/api/admin/wallet/disputes/${resolveTarget.id}/resolve`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không thể phân xử khiếu nại"));
      }
      const result = await res.json();
      setResolveTarget(null);
      setNotice(
        `Đã xử lý khiếu nại #${result.dispute_id} (${result.status}): Trả người làm ${formatVnd(
          result.worker_payout_amount
        )}, hoàn người thuê ${formatVnd(result.hirer_refund_amount)}.`
      );
      await loadAllAdminQueues();
      notifyBadgeChanged();
    } catch (err) {
      setResolveErr(err.message || "Lỗi phân xử khiếu nại");
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickRelease = async (item) => {
    if (busyId) return;
    setBusyId(`r-${item.job_request_id}`);
    setErrorMsg("");
    try {
      const res = await apiFetch(
        `/api/admin/wallet/shifts/${item.job_request_id}/release`,
        { method: "POST" }
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không thể giải ngân nhanh ca làm"));
      }
      setNotice(
        `Đã giải ngân nhanh ${formatVnd(item.final_payout)} cho ${item.worker_name}.`
      );
      await loadAllAdminQueues();
      notifyBadgeChanged();
    } catch (err) {
      setErrorMsg(err.message || "Lỗi giải ngân nhanh");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleUserStatus = async (targetUser) => {
    if (busyId) return;
    const nextActive = !targetUser.is_active;
    setBusyId(`u-${targetUser.id}`);
    setErrorMsg("");
    try {
      const res = await apiFetch(`/api/admin/users/${targetUser.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: nextActive }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không thể cập nhật trạng thái tài khoản"));
      }
      const updated = await res.json();
      setAdminUsers((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setNotice(
        nextActive
          ? `Đã mở khóa tài khoản ${updated.username}.`
          : `Đã khóa tài khoản ${updated.username} và thu hồi phiên đăng nhập.`
      );
      await loadAllAdminQueues();
    } catch (err) {
      setErrorMsg(err.message || "Lỗi cập nhật trạng thái người dùng");
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdatePostStatus = async (postId, nextStatus, reason = null) => {
    if (busyId) return;
    setBusyId(`p-${postId}`);
    setErrorMsg("");
    try {
      const res = await apiFetch(`/api/admin/posts/${postId}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: nextStatus,
          reason: reason ? reason.trim() : null,
        }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không thể cập nhật trạng thái bài đăng"));
      }
      const updated = await res.json();
      setAdminPosts((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setClosePostTarget(null);
      setClosePostReason("");
      setNotice(
        nextStatus === "closed"
          ? `Đã đóng/ẩn bài đăng "${updated.title}" và gửi thông báo tới chủ bài.`
          : `Đã mở lại bài đăng "${updated.title}".`
      );
      await loadAllAdminQueues();
    } catch (err) {
      setErrorMsg(err.message || "Lỗi cập nhật trạng thái bài đăng");
    } finally {
      setBusyId(null);
    }
  };

  const handleRefreshCurrent = () => {
    loadAllAdminQueues();
    if (activeTab === "users") loadAdminUsers();
    if (activeTab === "posts") loadAdminPosts();
  };

  const splitWorkerPreview =
    resolveTarget && resolution === "resolved_split"
      ? Math.max(0, Number(workerShareInput) || 0)
      : 0;
  const splitHirerPreview = resolveTarget
    ? Math.max(0, resolveTarget.escrow_amount - splitWorkerPreview)
    : 0;

  return (
    <div className="admin-page">
      <div className="wallet-breadcrumb">
        <Link to="/">Trang chủ</Link>
        <span>/</span>
        <span>Quản trị Admin</span>
      </div>

      <header className="wallet-header">
        <h1>Bảng điều khiển Quản trị viên</h1>
        <p>
          Giám sát tổng quan sàn, duyệt rút tiền, phân xử khiếu nại bảo lãnh (Escrow),
          quản lý người dùng và kiểm duyệt bài đăng
        </p>
      </header>

      {/* 4 KPI TỔNG QUAN */}
      <section className="admin-kpi-grid" aria-label="Thống kê tổng quan Admin">
        <article className="admin-kpi-card">
          <div className="admin-kpi-label">
            <i className="bi bi-people-fill" style={{ color: "#2563eb" }}></i> Người dùng
          </div>
          <div className="admin-kpi-value">{overview ? overview.total_users : "—"}</div>
          <div className="admin-kpi-sub">
            Hoạt động: <strong>{overview?.active_users ?? "—"}</strong> • Đã khóa:{" "}
            <strong>{overview?.locked_users ?? "—"}</strong>
          </div>
        </article>

        <article className="admin-kpi-card">
          <div className="admin-kpi-label">
            <i className="bi bi-shield-lock-fill" style={{ color: "#d97706" }}></i> Tổng bảo
            lãnh (Escrow)
          </div>
          <div className="admin-kpi-value" style={{ color: "#d97706" }}>
            {overview ? formatVnd(overview.total_escrow_frozen) : "—"}
          </div>
          <div className="admin-kpi-sub">
            Khả dụng toàn sàn:{" "}
            <strong>{overview ? formatVnd(overview.total_wallet_balance) : "—"}</strong>
          </div>
        </article>

        <article className="admin-kpi-card">
          <div className="admin-kpi-label">
            <i className="bi bi-cash-stack" style={{ color: "#ea580c" }}></i> Rút tiền chờ
            duyệt
          </div>
          <div className="admin-kpi-value" style={{ color: "#ea580c" }}>
            {overview ? overview.pending_withdrawals_count : withdrawals.length}
          </div>
          <div className="admin-kpi-sub">
            Tổng tiền:{" "}
            <strong>
              {overview ? formatVnd(overview.pending_withdrawals_amount) : "—"}
            </strong>
          </div>
        </article>

        <article className="admin-kpi-card">
          <div className="admin-kpi-label">
            <i className="bi bi-shield-exclamation" style={{ color: "#e11d48" }}></i> Khiếu
            nại & Tin mở
          </div>
          <div className="admin-kpi-value" style={{ color: "#e11d48" }}>
            {overview ? overview.open_disputes_count : disputes.length}
          </div>
          <div className="admin-kpi-sub">
            Chờ giải ngân: <strong>{overview?.pending_releases_count ?? pendingReleases.length}</strong>{" "}
            • Tin mở: <strong>{overview?.open_posts_count ?? "—"}</strong>
          </div>
        </article>
      </section>

      {notice && (
        <div className="wallet-banner-ok" role="status">
          <span>
            <i className="bi bi-check-circle-fill"></i> {notice}
          </span>
          <button type="button" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="wallet-banner-err" role="alert">
          <span>
            <i className="bi bi-exclamation-triangle-fill"></i> {errorMsg}
          </span>
          <button type="button" onClick={handleRefreshCurrent}>
            Thử lại
          </button>
        </div>
      )}

      <section className="wallet-history-card">
        <div className="wallet-toolbar">
          <div className="wallet-tabs">
            <button
              type="button"
              className={`wallet-tab-pill ${activeTab === "withdrawals" ? "active" : ""}`}
              onClick={() => setActiveTab("withdrawals")}
            >
              <i className="bi bi-cash-stack"></i> Duyệt rút tiền ({withdrawals.length})
            </button>
            <button
              type="button"
              className={`wallet-tab-pill ${activeTab === "disputes" ? "active" : ""}`}
              onClick={() => setActiveTab("disputes")}
            >
              <i className="bi bi-shield-exclamation"></i> Khiếu nại ({disputes.length})
            </button>
            <button
              type="button"
              className={`wallet-tab-pill ${activeTab === "releases" ? "active" : ""}`}
              onClick={() => setActiveTab("releases")}
            >
              <i className="bi bi-lightning-charge"></i> Giải ngân nhanh ({pendingReleases.length})
            </button>
            <button
              type="button"
              className={`wallet-tab-pill ${activeTab === "users" ? "active" : ""}`}
              onClick={() => setActiveTab("users")}
            >
              <i className="bi bi-people"></i> Quản lý người dùng
              {overview ? ` (${overview.total_users})` : ""}
            </button>
            <button
              type="button"
              className={`wallet-tab-pill ${activeTab === "posts" ? "active" : ""}`}
              onClick={() => setActiveTab("posts")}
            >
              <i className="bi bi-file-earmark-text"></i> Quản lý bài đăng
              {overview ? ` (${overview.total_posts_count})` : ""}
            </button>
          </div>

          <button
            type="button"
            className="w-btn-outline"
            style={{ height: "34px", padding: "0 12px", fontSize: "12.5px" }}
            onClick={handleRefreshCurrent}
          >
            <i className="bi bi-arrow-clockwise"></i> Làm mới
          </button>
        </div>

        {loading &&
          activeTab !== "users" &&
          activeTab !== "posts" &&
          withdrawals.length === 0 &&
          disputes.length === 0 &&
          pendingReleases.length === 0 && (
            <p className="wallet-empty">Đang tải danh sách xử lý...</p>
          )}

        {/* TAB 1: DUYỆT RÚT TIỀN */}
        {activeTab === "withdrawals" && (
          <div className="admin-cards">
            {!loading && withdrawals.length === 0 && (
              <p className="wallet-empty">Hiện không có yêu cầu rút tiền nào đang chờ duyệt.</p>
            )}
            {withdrawals.map((w) => (
              <div key={w.id} className="admin-item-card">
                <div className="admin-item-main">
                  <div className="admin-item-title">
                    {w.username} ({w.email}) • Rút {formatVnd(w.amount)}
                  </div>
                  <div className="admin-item-sub">
                    Ngân hàng: <strong>{w.bank_name || "N/A"}</strong> • STK:{" "}
                    <strong>{w.bank_account_number || "N/A"}</strong> • Chủ TK:{" "}
                    <strong>{w.bank_account_holder || "N/A"}</strong>
                  </div>
                  <div className="admin-item-sub">
                    Mã giao dịch: {w.provider_ref || `#${w.id}`} • Tạo lúc:{" "}
                    {formatDateTime(w.created_at)}
                  </div>
                </div>
                <div className="admin-item-actions">
                  <button
                    type="button"
                    className="w-btn-danger"
                    disabled={busyId === `w-${w.id}`}
                    onClick={() => {
                      setRejectTarget(w);
                      setRejectReason("");
                    }}
                  >
                    Từ chối
                  </button>
                  <button
                    type="button"
                    className="w-btn-green"
                    disabled={busyId === `w-${w.id}`}
                    onClick={() => handleApproveWithdrawal(w.id)}
                  >
                    <i className="bi bi-check2-circle"></i>{" "}
                    {busyId === `w-${w.id}` ? "Đang xử lý..." : "Duyệt rút tiền"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 2: KHIẾU NẠI */}
        {activeTab === "disputes" && (
          <div className="admin-cards">
            {!loading && disputes.length === 0 && (
              <p className="wallet-empty">Không có khiếu nại nào đang mở.</p>
            )}
            {disputes.map((d) => (
              <div key={d.id} className="admin-item-card">
                <div className="admin-item-main">
                  <div className="admin-item-title">
                    Khiếu nại #{d.id}: {d.post_title}
                  </div>
                  <div className="admin-item-sub">
                    Người thuê: <strong>{d.hirer_name}</strong> • Người làm:{" "}
                    <strong>{d.worker_name}</strong> • Tiền bảo lãnh đang giữ:{" "}
                    <strong style={{ color: "#d97706" }}>{formatVnd(d.escrow_amount)}</strong>
                  </div>
                  <div className="admin-item-sub">
                    Nội dung khiếu nại: &ldquo;{d.description_proof}&rdquo; •{" "}
                    {formatDateTime(d.created_at)}
                  </div>
                </div>
                <div className="admin-item-actions">
                  <button
                    type="button"
                    className="w-btn-orange"
                    style={{ padding: "0 14px" }}
                    onClick={() => openResolveModal(d)}
                  >
                    Phân xử & Chia tiền
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: GIẢI NGÂN NHANH */}
        {activeTab === "releases" && (
          <div className="admin-cards">
            {!loading && pendingReleases.length === 0 && (
              <p className="wallet-empty">
                Không có ca hoàn thành nào đang chờ giải ngân.
              </p>
            )}
            {pendingReleases.map((r) => (
              <div key={r.job_history_id} className="admin-item-card">
                <div className="admin-item-main">
                  <div className="admin-item-title">
                    Ca #{r.job_request_id}: {r.post_title}
                  </div>
                  <div className="admin-item-sub">
                    Người thuê: <strong>{r.hirer_name}</strong> → Người làm:{" "}
                    <strong>{r.worker_name}</strong> • Tiền công:{" "}
                    <strong style={{ color: "#16a34a" }}>{formatVnd(r.final_payout)}</strong>
                  </div>
                  <div className="admin-item-sub">
                    Check-in: {formatDateTime(r.checkin_at)} • Check-out:{" "}
                    {formatDateTime(r.checkout_at)}
                  </div>
                </div>
                <div className="admin-item-actions">
                  <button
                    type="button"
                    className="w-btn-orange"
                    style={{ padding: "0 14px" }}
                    disabled={busyId === `r-${r.job_request_id}`}
                    onClick={() => handleQuickRelease(r)}
                  >
                    <i className="bi bi-lightning-charge-fill"></i>{" "}
                    {busyId === `r-${r.job_request_id}`
                      ? "Đang giải ngân..."
                      : "Giải ngân nhanh"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 4: QUẢN LÝ NGƯỜI DÙNG */}
        {activeTab === "users" && (
          <div className="admin-cards">
            <div className="admin-filter-row">
              <div className="wallet-search-box admin-search-input">
                <i className="bi bi-search"></i>
                <input
                  type="search"
                  placeholder="Tìm theo tên, email, SĐT..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </div>
              <select
                className="wallet-select"
                aria-label="Lọc trạng thái tài khoản"
                value={userStatusFilter}
                onChange={(e) => setUserStatusFilter(e.target.value)}
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="active">Đang hoạt động</option>
                <option value="locked">Đã khóa</option>
              </select>
            </div>

            {loadingUsers && adminUsers.length === 0 && (
              <p className="wallet-empty">Đang tải danh sách người dùng...</p>
            )}
            {!loadingUsers && adminUsers.length === 0 && (
              <p className="wallet-empty">Không tìm thấy người dùng phù hợp.</p>
            )}

            {adminUsers.map((u) => {
              const isSelf = u.id === user.id;
              const isOtherAdmin = u.role === "admin" && !isSelf;
              const lockDisabled = isSelf || isOtherAdmin || busyId === `u-${u.id}`;
              return (
                <div key={u.id} className="admin-item-card">
                  <div className="admin-item-main">
                    <div className="admin-item-title-row">
                      <span className="admin-item-title">
                        #{u.id} • {u.username}
                      </span>
                      <span
                        className={`admin-pill ${u.role === "admin" ? "admin" : "member"}`}
                      >
                        {u.role === "admin" ? "Admin" : "Thành viên"}
                      </span>
                      <span
                        className={`admin-pill ${u.is_active ? "active" : "locked"}`}
                      >
                        {u.is_active ? "Đang hoạt động" : "Đã khóa"}
                      </span>
                    </div>
                    <div className="admin-item-sub">
                      Email: <strong>{u.email}</strong>
                      {u.phone_number ? ` • SĐT: ${u.phone_number}` : ""} • Uy tín:{" "}
                      <strong>{u.trust_score}/100</strong>
                    </div>
                    <div className="admin-item-sub">
                      Ví khả dụng: <strong>{formatVnd(u.wallet_balance)}</strong> • Tạm
                      giữ: <strong>{formatVnd(u.wallet_frozen_balance)}</strong> • Tham gia:{" "}
                      {formatDateTime(u.created_at)}
                    </div>
                  </div>
                  <div className="admin-item-actions">
                    <Link
                      to={`/users/${u.id}`}
                      className="w-btn-outline"
                      style={{
                        height: "36px",
                        padding: "0 12px",
                        display: "inline-flex",
                        alignItems: "center",
                        textDecoration: "none",
                        fontSize: "12.5px",
                      }}
                    >
                      Hồ sơ
                    </Link>
                    {!isSelf && !isOtherAdmin && (
                      <button
                        type="button"
                        className={u.is_active ? "w-btn-danger" : "w-btn-green"}
                        disabled={lockDisabled}
                        onClick={() => handleToggleUserStatus(u)}
                      >
                        <i
                          className={`bi ${
                            u.is_active ? "bi-lock-fill" : "bi-unlock-fill"
                          }`}
                        ></i>{" "}
                        {busyId === `u-${u.id}`
                          ? "Đang xử lý..."
                          : u.is_active
                          ? "Khóa tài khoản"
                          : "Mở khóa"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 5: QUẢN LÝ BÀI ĐĂNG */}
        {activeTab === "posts" && (
          <div className="admin-cards">
            <div className="admin-filter-row">
              <div className="wallet-search-box admin-search-input">
                <i className="bi bi-search"></i>
                <input
                  type="search"
                  placeholder="Tìm tiêu đề, địa chỉ, người đăng..."
                  value={postSearch}
                  onChange={(e) => setPostSearch(e.target.value)}
                />
              </div>
              <select
                className="wallet-select"
                aria-label="Lọc trạng thái bài đăng"
                value={postStatusFilter}
                onChange={(e) => setPostStatusFilter(e.target.value)}
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="open">Đang mở</option>
                <option value="closed">Đã đóng / Ẩn</option>
              </select>
              <select
                className="wallet-select"
                aria-label="Lọc loại bài đăng"
                value={postTypeFilter}
                onChange={(e) => setPostTypeFilter(e.target.value)}
              >
                <option value="all">Mọi loại bài</option>
                <option value="hiring">Tuyển việc</option>
                <option value="seeking">Tìm việc</option>
                <option value="social">Chia sẻ</option>
              </select>
            </div>

            {loadingPosts && adminPosts.length === 0 && (
              <p className="wallet-empty">Đang tải danh sách bài đăng...</p>
            )}
            {!loadingPosts && adminPosts.length === 0 && (
              <p className="wallet-empty">Không có bài đăng phù hợp bộ lọc.</p>
            )}

            {adminPosts.map((p) => (
              <div key={p.id} className="admin-item-card">
                <div className="admin-item-main">
                  <div className="admin-item-title-row">
                    <span className="admin-item-title">
                      #{p.id} • {p.title}
                    </span>
                    <span className="admin-pill member">{formatPostType(p.post_type)}</span>
                    {p.is_urgent && (
                      <span className="admin-pill urgent">Tuyển gấp</span>
                    )}
                    <span
                      className={`admin-pill ${p.status === "open" ? "active" : "locked"}`}
                    >
                      {p.status === "open" ? "Đang mở" : "Đã đóng"}
                    </span>
                  </div>
                  <div className="admin-item-sub">
                    Người đăng: <strong>{p.owner_name}</strong> ({p.owner_email})
                    {p.wage_amount != null
                      ? ` • Mức công: ${formatVnd(p.wage_amount)}/${
                          p.wage_unit === "hour" ? "giờ" : "ca"
                        }`
                      : ""}
                  </div>
                  <div className="admin-item-sub">
                    {p.work_address ? `Địa điểm: ${p.work_address} • ` : ""}
                    Đăng lúc: {formatDateTime(p.created_at)}
                  </div>
                </div>
                <div className="admin-item-actions">
                  {p.status === "open" ? (
                    <button
                      type="button"
                      className="w-btn-danger"
                      disabled={busyId === `p-${p.id}`}
                      onClick={() => {
                        setClosePostTarget(p);
                        setClosePostReason("");
                      }}
                    >
                      <i className="bi bi-eye-slash-fill"></i> Đóng / Ẩn tin
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="w-btn-green"
                      disabled={busyId === `p-${p.id}`}
                      onClick={() => handleUpdatePostStatus(p.id, "open")}
                    >
                      <i className="bi bi-arrow-counterclockwise"></i>{" "}
                      {busyId === `p-${p.id}` ? "Đang xử lý..." : "Mở lại tin"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* MODAL TỪ CHỐI RÚT TIỀN */}
      {rejectTarget && (
        <div
          className="wallet-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyId) setRejectTarget(null);
          }}
        >
          <div className="wallet-modal-card">
            <div className="wallet-modal-head">
              <h3>Từ chối lệnh rút #{rejectTarget.id}</h3>
              <button
                type="button"
                className="wallet-modal-close"
                disabled={Boolean(busyId)}
                onClick={() => setRejectTarget(null)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <form onSubmit={handleRejectWithdrawal} className="wallet-field" style={{ gap: 12 }}>
              <p style={{ fontSize: 13, color: "#475569" }}>
                Số tiền <strong>{formatVnd(rejectTarget.amount)}</strong> sẽ được hoàn trả từ{" "}
                <em>Tạm giữ</em> về <em>Số dư khả dụng</em> của {rejectTarget.username}.
              </p>
              <div className="wallet-field">
                <label htmlFor="adm-reject-reason">Lý do từ chối (tùy chọn)</label>
                <input
                  id="adm-reject-reason"
                  type="text"
                  placeholder="Ví dụ: Sai tên chủ tài khoản ngân hàng"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
              </div>
              <button type="submit" className="w-btn-danger" disabled={Boolean(busyId)}>
                Xác nhận từ chối & hoàn tiền
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PHÂN XỬ KHIẾU NẠI */}
      {resolveTarget && (
        <div
          className="wallet-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyId) setResolveTarget(null);
          }}
        >
          <div className="wallet-modal-card">
            <div className="wallet-modal-head">
              <h3>Phân xử khiếu nại #{resolveTarget.id}</h3>
              <button
                type="button"
                className="wallet-modal-close"
                disabled={Boolean(busyId)}
                onClick={() => setResolveTarget(null)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            {resolveErr && (
              <div className="wallet-banner-err">
                <span>{resolveErr}</span>
              </div>
            )}

            <div className="wallet-qr-details">
              <div className="wallet-qr-line">
                <span>Tổng tiền bảo lãnh:</span>
                <strong style={{ color: "#d97706" }}>
                  {formatVnd(resolveTarget.escrow_amount)}
                </strong>
              </div>
              <div className="wallet-qr-line">
                <span>Người thuê / Người làm:</span>
                <strong>
                  {resolveTarget.hirer_name} ↔ {resolveTarget.worker_name}
                </strong>
              </div>
            </div>

            <form onSubmit={handleResolveDispute} className="wallet-field" style={{ gap: 12 }}>
              <div className="admin-radio-group">
                <label
                  className={`admin-radio-option ${
                    resolution === "resolved_worker" ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="resolution"
                    checked={resolution === "resolved_worker"}
                    onChange={() => setResolution("resolved_worker")}
                  />
                  <span>Trả toàn bộ cho người làm ({resolveTarget.worker_name})</span>
                </label>

                <label
                  className={`admin-radio-option ${
                    resolution === "resolved_hirer" ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="resolution"
                    checked={resolution === "resolved_hirer"}
                    onChange={() => setResolution("resolved_hirer")}
                  />
                  <span>Hoàn toàn bộ cho người thuê ({resolveTarget.hirer_name})</span>
                </label>

                <label
                  className={`admin-radio-option ${
                    resolution === "resolved_split" ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="resolution"
                    checked={resolution === "resolved_split"}
                    onChange={() => setResolution("resolved_split")}
                  />
                  <span>Chia tiền đôi bên (resolved_split)</span>
                </label>
              </div>

              {resolution === "resolved_split" && (
                <div className="wallet-field">
                  <label htmlFor="adm-worker-share">
                    Số tiền trả người làm ({resolveTarget.worker_name})
                  </label>
                  <input
                    id="adm-worker-share"
                    type="number"
                    min={1}
                    max={Math.max(1, resolveTarget.escrow_amount - 1)}
                    value={workerShareInput}
                    onChange={(e) => setWorkerShareInput(e.target.value)}
                    required
                  />
                  <span className="wallet-kpi-sub">
                    Dự kiến: Người làm nhận{" "}
                    <strong>{formatVnd(splitWorkerPreview)}</strong> • Hoàn người thuê{" "}
                    <strong>{formatVnd(splitHirerPreview)}</strong>
                  </span>
                </div>
              )}

              <div className="wallet-field">
                <label htmlFor="adm-decision-note">Ghi chú quyết định (bắt buộc)</label>
                <textarea
                  id="adm-decision-note"
                  rows={3}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  required
                />
              </div>

              <button type="submit" className="w-btn-orange" disabled={Boolean(busyId)}>
                {busyId ? "Đang xử lý giao dịch..." : "Xác nhận phân xử & Giải ngân"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL ĐÓNG / ẨN BÀI ĐĂNG VI PHẠM */}
      {closePostTarget && (
        <div
          className="wallet-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyId) setClosePostTarget(null);
          }}
        >
          <div className="wallet-modal-card">
            <div className="wallet-modal-head">
              <h3>Đóng / Ẩn bài đăng #{closePostTarget.id}</h3>
              <button
                type="button"
                className="wallet-modal-close"
                disabled={Boolean(busyId)}
                onClick={() => setClosePostTarget(null)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleUpdatePostStatus(closePostTarget.id, "closed", closePostReason);
              }}
              className="wallet-field"
              style={{ gap: 12 }}
            >
              <p style={{ fontSize: 13, color: "#475569" }}>
                Bài đăng <strong>&ldquo;{closePostTarget.title}&rdquo;</strong> của{" "}
                <strong>{closePostTarget.owner_name}</strong> sẽ được chuyển sang trạng thái{" "}
                <em>Đã đóng</em> và ẩn khỏi bảng tin mở.
              </p>
              <div className="wallet-field">
                <label htmlFor="adm-close-post-reason">Lý do đóng bài (tùy chọn)</label>
                <input
                  id="adm-close-post-reason"
                  type="text"
                  maxLength={255}
                  placeholder="Ví dụ: Nội dung thiếu thông tin ca làm hoặc vi phạm quy định"
                  value={closePostReason}
                  onChange={(e) => setClosePostReason(e.target.value)}
                />
              </div>
              <button type="submit" className="w-btn-danger" disabled={Boolean(busyId)}>
                {busyId === `p-${closePostTarget.id}`
                  ? "Đang đóng bài..."
                  : "Xác nhận đóng / ẩn bài đăng"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
