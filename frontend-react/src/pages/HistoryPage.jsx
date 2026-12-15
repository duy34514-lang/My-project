import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/auth-context.js";
import { apiFetch, apiUrl, parseApiError } from "../lib/api.js";
import "../styles/invites.css";
import "../styles/history.css";

function formatTimeOnly(iso) {
  if (!iso) return "--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatDateOnly(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("vi-VN");
}

function formatAutoReleaseCountdown(autoReleaseIso) {
  if (!autoReleaseIso) return "Chờ giải ngân";
  const targetMs = new Date(autoReleaseIso).getTime();
  if (Number.isNaN(targetMs)) return "Chờ giải ngân";
  const diffMin = Math.floor((targetMs - Date.now()) / 60000);
  if (diffMin <= 0) return "Chờ giải ngân (đến hạn)";
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return `Chờ giải ngân (còn ${hrs}h ${mins}p)`;
}

export default function HistoryPage() {
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();

  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    completed_count: 0,
    total_income: 0,
    avg_rating: null,
    review_count: 0,
    completion_rate: null,
    abandoned_count: 0,
    disputed_count: 0,
    total_history_count: 0,
  });
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState(null);

  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [searchText, setSearchText] = useState("");

  const [detailModalItem, setDetailModalItem] = useState(null);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [ratingVal, setRatingVal] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);

  const [disputeTarget, setDisputeTarget] = useState(null);
  const [disputeText, setDisputeText] = useState("");
  const [disputeError, setDisputeError] = useState("");
  const [submittingDispute, setSubmittingDispute] = useState(false);

  const loadHistory = useCallback(async () => {
    const [listRes, sumRes] = await Promise.all([
      apiFetch("/api/job-requests?scope=work_history"),
      apiFetch("/api/job-requests/history-summary"),
    ]);
    if (!listRes.ok) {
      throw new Error(
        await parseApiError(listRes, "Không tải được lịch sử làm việc")
      );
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
    loadHistory()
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
  }, [loadHistory]);

  const counts = useMemo(() => {
    let completed = 0;
    let disputed = 0;
    let abandoned = 0;
    for (const item of items) {
      const st = item.history?.status;
      if (st === "completed") completed += 1;
      else if (st === "disputed") disputed += 1;
      else if (st === "abandoned") abandoned += 1;
    }
    return { all: items.length, completed, disputed, abandoned };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return items.filter((item) => {
      const st = item.history?.status;
      if (statusFilter !== "all" && st !== statusFilter) return false;
      const isWorker =
        currentUser && Number(currentUser.id) === Number(item.worker_id);
      if (roleFilter === "worker" && !isWorker) return false;
      if (roleFilter === "hirer" && isWorker) return false;
      if (!q) return true;
      return [
        item.post?.title,
        item.post?.work_address,
        item.hirer?.username,
        item.worker?.username,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [currentUser, items, roleFilter, searchText, statusFilter]);

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!reviewTarget || submittingReview) return;
    setSubmittingReview(true);
    setReviewError("");
    try {
      const res = await apiFetch(
        `/api/job-requests/${reviewTarget.id}/review`,
        {
          method: "POST",
          body: JSON.stringify({
            rating: ratingVal,
            comment: reviewComment.trim() || null,
          }),
        }
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không gửi được đánh giá"));
      }
      const updated = await res.json();
      setItems((prev) =>
        prev.map((it) => (it.id === reviewTarget.id ? updated : it))
      );
      setReviewTarget(null);
      setReviewComment("");
      setRatingVal(5);
      setBanner({ type: "success", text: "Đã gửi đánh giá thành công!" });
    } catch (err) {
      setReviewError(err.message || "Gửi đánh giá thất bại");
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleDisputeSubmit = async (e) => {
    e.preventDefault();
    if (!disputeTarget || submittingDispute) return;
    const trimmed = disputeText.trim();
    if (trimmed.length < 5) {
      setDisputeError("Vui lòng mô tả sự cố tối thiểu 5 ký tự.");
      return;
    }
    setSubmittingDispute(true);
    setDisputeError("");
    try {
      const res = await apiFetch(
        `/api/job-requests/${disputeTarget.id}/dispute`,
        {
          method: "POST",
          body: JSON.stringify({ description_proof: trimmed }),
        }
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không gửi được khiếu nại"));
      }
      setDisputeTarget(null);
      setDisputeText("");
      const refreshed = await loadHistory();
      setItems(refreshed.listData);
      if (refreshed.sumData) setSummary(refreshed.sumData);
      setBanner({
        type: "success",
        text: "Đã gửi khiếu nại (Dispute). Hệ thống đang xử lý.",
      });
    } catch (err) {
      setDisputeError(err.message || "Gửi khiếu nại thất bại");
    } finally {
      setSubmittingDispute(false);
    }
  };

  return (
    <div className="wh-page">
      <div className="wh-breadcrumb">
        <Link to="/">Trang chủ</Link> / Lịch sử làm việc
      </div>

      <div>
        <h1 className="wh-title">Lịch sử làm việc</h1>
        <p className="wh-sub">
          Theo dõi các ca đã hoàn thành, trạng thái giải ngân, khiếu nại và
          đánh giá đối tác
        </p>
      </div>

      {/* 4 KPI Cards */}
      <div className="wh-kpi-grid">
        <div className="wh-kpi-card">
          <div className="wh-kpi-ico">
            <i className="bi bi-card-checklist"></i>
          </div>
          <div>
            <div className="wh-kpi-label">Tổng ca hoàn thành</div>
            <div className="wh-kpi-val">{summary.completed_count} ca</div>
            <div className="wh-kpi-sub">
              {summary.completion_rate != null
                ? `Thành công ${summary.completion_rate}%`
                : "Chưa có ca kết thúc"}
            </div>
          </div>
        </div>

        <div className="wh-kpi-card">
          <div className="wh-kpi-ico">
            <i className="bi bi-wallet2"></i>
          </div>
          <div>
            <div className="wh-kpi-label">Tổng thu nhập</div>
            <div className="wh-kpi-val orange">
              {Number(summary.total_income || 0).toLocaleString("vi-VN")}đ
            </div>
            <div className="wh-kpi-sub">Đã nhận về ví</div>
          </div>
        </div>

        <div className="wh-kpi-card">
          <div className="wh-kpi-ico">
            <i className="bi bi-star"></i>
          </div>
          <div>
            <div className="wh-kpi-label">Đánh giá trung bình</div>
            <div className="wh-kpi-val">
              {summary.avg_rating != null ? (
                <>
                  <span>{summary.avg_rating.toFixed(1)} / 5.0</span>
                  <i className="bi bi-star-fill"></i>
                </>
              ) : (
                "Chưa có"
              )}
            </div>
            <div className="wh-kpi-sub">{summary.review_count} lượt đánh giá</div>
          </div>
        </div>

        <div className="wh-kpi-card">
          <div className="wh-kpi-ico">
            <i className="bi bi-shield-check"></i>
          </div>
          <div>
            <div className="wh-kpi-label">Tỷ lệ hoàn thành</div>
            <div className="wh-kpi-val green">
              {summary.completion_rate != null
                ? `${summary.completion_rate}%`
                : "100%"}
            </div>
            <div className="wh-kpi-sub">
              {summary.abandoned_count} ca bỏ giữa chừng
            </div>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="wh-toolbar">
        <div className="wh-filter-pills">
          <button
            type="button"
            className={`wh-filter-pill ${statusFilter === "all" ? "active" : ""}`}
            onClick={() => setStatusFilter("all")}
          >
            Tất cả ({counts.all})
          </button>
          <button
            type="button"
            className={`wh-filter-pill ${
              statusFilter === "completed" ? "active" : ""
            }`}
            onClick={() => setStatusFilter("completed")}
          >
            <i className="bi bi-check-circle-fill wh-pill-dot green"></i>
            <span>Đã hoàn thành ({counts.completed})</span>
          </button>
          <button
            type="button"
            className={`wh-filter-pill ${
              statusFilter === "disputed" ? "active" : ""
            }`}
            onClick={() => setStatusFilter("disputed")}
          >
            <i className="bi bi-exclamation-triangle-fill wh-pill-dot red"></i>
            <span>Khiếu nại ({counts.disputed})</span>
          </button>
          <button
            type="button"
            className={`wh-filter-pill ${
              statusFilter === "abandoned" ? "active" : ""
            }`}
            onClick={() => setStatusFilter("abandoned")}
          >
            <i className="bi bi-x-circle-fill wh-pill-dot red"></i>
            <span>Đã hủy / Bỏ ca ({counts.abandoned})</span>
          </button>
        </div>

        <div className="wh-right-filters">
          <select
            className="wh-select"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Lọc vai trò"
          >
            <option value="all">Vai trò: Tất cả</option>
            <option value="worker">Người làm</option>
            <option value="hirer">Người tuyển</option>
          </select>

          <div className="wh-search">
            <i className="bi bi-search"></i>
            <input
              type="search"
              placeholder="Tìm theo công việc..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
        </div>
      </div>

      {banner && (
        <div className={`wh-banner ${banner.type}`} role="status">
          {banner.text}
        </div>
      )}

      {loading ? (
        <section className="wh-card">
          <p className="wh-sub">Đang tải lịch sử làm việc...</p>
        </section>
      ) : filteredItems.length === 0 ? (
        <section className="wh-card">
          <p className="wh-sub">
            Chưa có ca làm việc nào trong lịch sử. Sau khi hoàn thành Check-out
            hoặc Xác nhận giải ngân, công việc sẽ hiển thị tại đây.
          </p>
        </section>
      ) : (
        <div className="wh-list">
          {filteredItems.map((item) => {
            const isWorker =
              currentUser && Number(currentUser.id) === Number(item.worker_id);
            const partner = isWorker ? item.hirer : item.worker;
            const hist = item.history;
            const st = hist?.status;
            const baseWage =
              item.agreed_wage != null
                ? item.agreed_wage
                : item.post?.wage_amount;
            const bonus = item.post?.is_urgent
              ? Number(item.post?.urgent_bonus || 0)
              : 0;
            const totalPay =
              hist?.final_payout != null
                ? hist.final_payout
                : baseWage != null
                  ? Number(baseWage) + bonus
                  : null;
            const dateLabel = formatDateOnly(
              hist?.checkout_at || hist?.checkin_at || item.updated_at
            );

            return (
              <article key={item.id} className="wh-card">
                <div className="wh-card-top">
                  <div>
                    <h3 className="wh-job-title">{item.post?.title}</h3>
                    <div className="wh-partner-line">
                      <button
                        type="button"
                        className="wh-partner-btn"
                        onClick={() => navigate(`/users/${partner.id}`)}
                      >
                        {partner.username}
                      </button>
                      <span>•</span>
                      <span>
                        {isWorker ? "Người tuyển dụng" : "Người được thuê"}
                      </span>
                    </div>
                  </div>

                  <div className="wh-badges">
                    {st === "completed" && (
                      <>
                        <span className="wh-badge completed">
                          <i className="bi bi-check-circle-fill"></i> Đã hoàn thành
                          (completed)
                        </span>
                        {hist?.released_at ? (
                          <span className="wh-badge released">
                            <i className="bi bi-cash-stack"></i> Đã giải ngân vào ví
                          </span>
                        ) : (
                          <span className="wh-badge waiting-payout">
                            <i className="bi bi-clock"></i>{" "}
                            {formatAutoReleaseCountdown(hist?.auto_release_at)}
                          </span>
                        )}
                      </>
                    )}
                    {st === "disputed" && (
                      <span className="wh-badge disputed">
                        <i className="bi bi-exclamation-triangle-fill"></i> Đang
                        xử lý khiếu nại (disputed)
                      </span>
                    )}
                    {st === "abandoned" && (
                      <span className="wh-badge abandoned">
                        <i className="bi bi-x-circle"></i> Đã hủy / Bỏ ca
                        (abandoned)
                      </span>
                    )}
                  </div>
                </div>

                <div className="wh-card-middle">
                  <div className="wh-shift-info">
                    <div className="wh-shift-line">
                      <i className="bi bi-clock"></i>
                      <span>
                        Check-in: {formatTimeOnly(hist?.checkin_at)} •
                        Check-out: {formatTimeOnly(hist?.checkout_at)}{" "}
                        {dateLabel ? `(${dateLabel})` : ""}
                      </span>
                    </div>
                    {item.post?.work_address && (
                      <div className="wh-shift-line">
                        <i className="bi bi-geo-alt"></i>
                        <span>{item.post.work_address}</span>
                      </div>
                    )}
                  </div>

                  <div className="wh-mini-proofs">
                    {hist?.checkin_img_url && (
                      <button
                        type="button"
                        className="wh-mini-proof-btn"
                        onClick={() => setDetailModalItem(item)}
                      >
                        <img
                          className="wh-mini-proof-thumb"
                          src={apiUrl(`/uploads/${hist.checkin_img_url}`)}
                          alt="Check-in"
                        />
                        <div>
                          <div className="wh-mini-proof-label">Check-in</div>
                          <div
                            className={`wh-mini-proof-gps ${
                              hist.checkin_gps_status === "out_of_range"
                                ? "warn"
                                : ""
                            }`}
                          >
                            {hist.checkin_gps_status === "valid"
                              ? "GPS hợp lệ"
                              : hist.checkin_gps_status === "out_of_range"
                                ? `Lệch ${hist.checkin_distance_m}m`
                                : "Đã ghi GPS"}
                          </div>
                        </div>
                      </button>
                    )}

                    {hist?.checkout_img_url && (
                      <button
                        type="button"
                        className="wh-mini-proof-btn"
                        onClick={() => setDetailModalItem(item)}
                      >
                        <img
                          className="wh-mini-proof-thumb"
                          src={apiUrl(`/uploads/${hist.checkout_img_url}`)}
                          alt="Check-out"
                        />
                        <div>
                          <div className="wh-mini-proof-label">Check-out</div>
                          <div
                            className={`wh-mini-proof-gps ${
                              hist.checkout_gps_status === "out_of_range"
                                ? "warn"
                                : ""
                            }`}
                          >
                            <i className="bi bi-check-circle-fill"></i>
                            {hist.checkout_gps_status === "valid"
                              ? "GPS hợp lệ"
                              : hist.checkout_gps_status === "out_of_range"
                                ? `Lệch ${hist.checkout_distance_m}m`
                                : "Đã ghi GPS"}
                          </div>
                        </div>
                      </button>
                    )}
                  </div>

                  <div className="wh-payout-col">
                    <div
                      className={`wh-payout-main ${
                        hist?.released_at ? "released" : ""
                      }`}
                    >
                      {isWorker ? "Thực nhận:" : "Đã chi / Dự kiến:"}{" "}
                      <strong>
                        {totalPay != null
                          ? `${Number(totalPay).toLocaleString("vi-VN")}đ`
                          : "Thỏa thuận"}
                      </strong>
                    </div>
                    {baseWage != null && (
                      <div className="wh-payout-breakdown">
                        {Number(baseWage).toLocaleString("vi-VN")}đ ca
                        {bonus > 0
                          ? ` + ${Number(bonus).toLocaleString("vi-VN")}đ thưởng gấp`
                          : ""}
                      </div>
                    )}
                  </div>
                </div>

                <div className="wh-card-bottom">
                  <div className="wh-bottom-left">
                    {hist?.my_review ? (
                      <div className="wh-saved-review-box">
                        <span>Bạn đã đánh giá:</span>
                        <span className="wh-saved-review-stars">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <i
                              key={star}
                              className={`bi ${
                                star <= hist.my_review.rating
                                  ? "bi-star-fill"
                                  : "bi-star"
                              }`}
                            ></i>
                          ))}
                        </span>
                        <strong>
                          {Number(hist.my_review.rating).toFixed(1)}
                        </strong>
                        {hist.my_review.comment && (
                          <span>— &ldquo;{hist.my_review.comment}&rdquo;</span>
                        )}
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="wh-text-link"
                          onClick={() => setDetailModalItem(item)}
                        >
                          Xem chi tiết GPS &amp; ảnh
                        </button>

                        {st === "completed" &&
                          !hist?.released_at &&
                          !hist?.dispute && (
                            <button
                              type="button"
                              className="wh-text-link danger"
                              onClick={() => {
                                setDisputeError("");
                                setDisputeText("");
                                setDisputeTarget(item);
                              }}
                            >
                              <i className="bi bi-exclamation-triangle"></i>
                              <span>Khiếu nại (Dispute)</span>
                            </button>
                          )}
                      </>
                    )}

                    {hist?.dispute && (
                      <span className="wh-badge disputed">
                        Khiếu nại: {hist.dispute.description_proof}
                      </span>
                    )}
                  </div>

                  {st === "completed" && !hist?.my_review ? (
                    <button
                      type="button"
                      className="wh-review-btn"
                      onClick={() => {
                        setRatingVal(5);
                        setReviewComment("");
                        setReviewError("");
                        setReviewTarget(item);
                      }}
                    >
                      <i className="bi bi-star"></i>
                      <span>
                        {isWorker
                          ? "Đánh giá nhà tuyển dụng"
                          : "Đánh giá người làm"}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="wh-detail-btn"
                      onClick={() => setDetailModalItem(item)}
                    >
                      Xem chi tiết
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Xem chi tiết GPS & ảnh */}
      {detailModalItem && (
        <div
          className="jr-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailModalItem(null);
          }}
        >
          <div className="jr-modal-card" style={{ maxWidth: "640px" }}>
            <div className="jr-modal-header">
              <h3>Chi tiết ca làm &amp; GPS: {detailModalItem.post?.title}</h3>
              <button
                type="button"
                className="jr-modal-close"
                onClick={() => setDetailModalItem(null)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <div className="jr-modal-body">
              <div className="wh-detail-photos">
                {detailModalItem.history?.checkin_img_url && (
                  <div className="wh-detail-photo-box">
                    <strong>Ảnh Check-in</strong>
                    <img
                      src={apiUrl(
                        `/uploads/${detailModalItem.history.checkin_img_url}`
                      )}
                      alt="Check-in"
                    />
                    <span>
                      Thời gian:{" "}
                      {formatTimeOnly(detailModalItem.history.checkin_at)} (
                      {formatDateOnly(detailModalItem.history.checkin_at)})
                    </span>
                    {detailModalItem.history.checkin_lat != null && (
                      <span>
                        Lat{" "}
                        {Number(detailModalItem.history.checkin_lat).toFixed(6)}{" "}
                        | Lng{" "}
                        {Number(detailModalItem.history.checkin_lng).toFixed(6)}
                      </span>
                    )}
                    {detailModalItem.history.checkin_distance_m != null && (
                      <span>
                        Khoảng cách GPS:{" "}
                        {detailModalItem.history.checkin_distance_m}m
                      </span>
                    )}
                  </div>
                )}

                {detailModalItem.history?.checkout_img_url && (
                  <div className="wh-detail-photo-box">
                    <strong>Ảnh Check-out</strong>
                    <img
                      src={apiUrl(
                        `/uploads/${detailModalItem.history.checkout_img_url}`
                      )}
                      alt="Check-out"
                    />
                    <span>
                      Thời gian:{" "}
                      {formatTimeOnly(detailModalItem.history.checkout_at)} (
                      {formatDateOnly(detailModalItem.history.checkout_at)})
                    </span>
                    {detailModalItem.history.checkout_lat != null && (
                      <span>
                        Lat{" "}
                        {Number(detailModalItem.history.checkout_lat).toFixed(
                          6
                        )}{" "}
                        | Lng{" "}
                        {Number(detailModalItem.history.checkout_lng).toFixed(
                          6
                        )}
                      </span>
                    )}
                    {detailModalItem.history.checkout_distance_m != null && (
                      <span>
                        Khoảng cách GPS:{" "}
                        {detailModalItem.history.checkout_distance_m}m
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="jr-modal-footer">
                <button
                  type="button"
                  className="jr-btn-secondary"
                  onClick={() => setDetailModalItem(null)}
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Đánh giá đối tác */}
      {reviewTarget && (
        <div
          className="jr-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingReview) {
              setReviewTarget(null);
            }
          }}
        >
          <div className="jr-modal-card">
            <div className="jr-modal-header">
              <h3>Đánh giá trải nghiệm làm việc</h3>
              <button
                type="button"
                className="jr-modal-close"
                disabled={submittingReview}
                onClick={() => setReviewTarget(null)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <form onSubmit={handleReviewSubmit} className="jr-modal-body">
              <div className="jr-field">
                <label>Chọn số sao đánh giá</label>
                <div className="wh-stars-picker">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      className={`wh-star-pick-btn ${
                        star <= ratingVal ? "active" : ""
                      }`}
                      onClick={() => setRatingVal(star)}
                    >
                      <i className="bi bi-star-fill"></i>
                    </button>
                  ))}
                  <span>{ratingVal} / 5 sao</span>
                </div>
              </div>

              <div className="jr-field">
                <label htmlFor="wh-review-comment">Nhận xét chi tiết</label>
                <textarea
                  id="wh-review-comment"
                  rows={3}
                  maxLength={1000}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Ví dụ: Anh chủ rất nhiệt tình, thanh toán đúng hẹn..."
                />
              </div>

              {reviewError && <div className="jr-modal-error">{reviewError}</div>}
              <div className="jr-modal-footer">
                <button
                  type="button"
                  className="jr-btn-secondary"
                  disabled={submittingReview}
                  onClick={() => setReviewTarget(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="jr-btn-primary"
                  disabled={submittingReview}
                >
                  {submittingReview ? "Đang gửi..." : "Gửi đánh giá"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Khiếu nại sự cố */}
      {disputeTarget && (
        <div
          className="jr-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingDispute) {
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
                disabled={submittingDispute}
                onClick={() => setDisputeTarget(null)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <form onSubmit={handleDisputeSubmit} className="jr-modal-body">
              <div className="jr-field">
                <label htmlFor="wh-dispute-desc">
                  Mô tả sự cố để khóa giải ngân và xử lý tranh chấp
                </label>
                <textarea
                  id="wh-dispute-desc"
                  rows={4}
                  maxLength={2000}
                  value={disputeText}
                  onChange={(e) => setDisputeText(e.target.value)}
                  placeholder="Nhập chi tiết vấn đề xảy ra..."
                  required
                />
              </div>
              {disputeError && (
                <div className="jr-modal-error">{disputeError}</div>
              )}
              <div className="jr-modal-footer">
                <button
                  type="button"
                  className="jr-btn-secondary"
                  disabled={submittingDispute}
                  onClick={() => setDisputeTarget(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="jr-btn-primary"
                  disabled={submittingDispute}
                >
                  {submittingDispute ? "Đang gửi..." : "Gửi khiếu nại"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
