import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import JobRequestModal from "../components/JobRequestModal.jsx";
import { useAuth } from "../context/auth-context.js";
import { apiFetch, apiUrl, parseApiError } from "../lib/api.js";
import "../styles/public-profile.css";

function getInitialLetter(name) {
  const cleaned = (name || "U").trim();
  return cleaned ? cleaned[0].toUpperCase() : "U";
}

function formatMonthYearVi(iso) {
  if (!iso) return "Không rõ";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Không rõ";
  return `Tháng ${d.getMonth() + 1}/${d.getFullYear()}`;
}

function formatDateVi(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("vi-VN");
}

function getTrustLabel(score) {
  if (score >= 80) return "Rất uy tín";
  if (score >= 50) return "Uy tín tốt";
  return "Cần cải thiện";
}

export default function PublicProfilePage() {
  const { userId } = useParams();
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();

  const [state, setState] = useState({
    loadedId: null,
    profile: null,
    reviews: [],
    error: "",
  });
  const [failedAvatarUrl, setFailedAvatarUrl] = useState(null);
  const [failedReviewerAvatars, setFailedReviewerAvatars] = useState({});
  const [loadingAllReviews, setLoadingAllReviews] = useState(false);
  const [actionNotice, setActionNotice] = useState("");
  const [inviteModalOpen, setInviteModalOpen] = useState(false);

  useEffect(() => {
    let active = true;

    Promise.all([
      apiFetch(`/api/users/${userId}`),
      apiFetch(`/api/users/${userId}/reviews?limit=5&offset=0`),
    ])
      .then(async ([profRes, revRes]) => {
        if (!active) return;
        if (!profRes.ok) {
          throw new Error(
            await parseApiError(profRes, "Không tìm thấy hồ sơ thành viên")
          );
        }
        const profData = await profRes.json();
        const revData = revRes.ok ? await revRes.json() : [];
        if (!active) return;
        setState({
          loadedId: String(userId),
          profile: profData,
          reviews: Array.isArray(revData) ? revData : [],
          error: "",
        });
        setActionNotice("");
      })
      .catch((err) => {
        if (!active) return;
        setState({
          loadedId: String(userId),
          profile: null,
          reviews: [],
          error: err.message || "Không thể tải hồ sơ thành viên",
        });
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const handleLoadAllReviews = async () => {
    if (loadingAllReviews) return;
    setLoadingAllReviews(true);
    try {
      const res = await apiFetch(`/api/users/${userId}/reviews?limit=50&offset=0`);
      if (res.ok) {
        const data = await res.json();
        setState((prev) => ({
          ...prev,
          reviews: Array.isArray(data) ? data : prev.reviews,
        }));
      }
    } finally {
      setLoadingAllReviews(false);
    }
  };

  const loading = state.loadedId !== String(userId);
  const { profile, reviews, error } = state;

  if (loading) {
    return (
      <section className="pp-card">
        <p className="pp-empty-text">Đang tải hồ sơ thành viên...</p>
      </section>
    );
  }

  if (error || !profile) {
    return (
      <div className="pp-page">
        <button
          type="button"
          className="pp-back-link"
          onClick={() => navigate("/")}
        >
          <i className="bi bi-arrow-left"></i>
          <span>Quay lại bảng tin</span>
        </button>
        <section className="pp-card">
          <p className="pp-empty-text">
            {error || "Không tìm thấy thông tin thành viên."}
          </p>
        </section>
      </div>
    );
  }

  const isOwnProfile = currentUser && Number(currentUser.id) === Number(profile.id);
  const age =
    profile.birth_year != null
      ? new Date().getFullYear() - Number(profile.birth_year)
      : null;
  const roleLabel =
    profile.role === "admin" ? "Quản trị viên" : "Thành viên / Ứng viên";

  return (
    <div className="pp-page">
      <button
        type="button"
        className="pp-back-link"
        onClick={() => navigate(-1)}
      >
        <i className="bi bi-arrow-left"></i>
        <span>Quay lại bảng tin</span>
      </button>

      <div className="pp-header">
        <div>
          <h1 className="pp-title">Hồ sơ thành viên: {profile.username}</h1>
          <p className="pp-subtitle">{roleLabel}</p>
        </div>

        <div className="pp-actions">
          {isOwnProfile ? (
            <button
              type="button"
              className="pp-btn-primary"
              onClick={() => navigate("/profile")}
            >
              <i className="bi bi-pencil-square"></i>
              <span>Chỉnh sửa hồ sơ</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className="pp-btn-secondary"
                onClick={() =>
                  setActionNotice("Tính năng Lưu hồ sơ đang được phát triển.")
                }
              >
                <i className="bi bi-bookmark"></i>
                <span>Lưu hồ sơ</span>
              </button>
              <button
                type="button"
                className="pp-btn-secondary"
                onClick={() => navigate(`/chat?userId=${profile.id}`)}
              >
                <i className="bi bi-chat-dots"></i>
                <span>Nhắn tin</span>
              </button>
              <button
                type="button"
                className="pp-btn-primary"
                onClick={() => {
                  setActionNotice("");
                  setInviteModalOpen(true);
                }}
              >
                <i className="bi bi-send-check"></i>
                <span>Gửi lời mời nhận việc</span>
              </button>
            </>
          )}
        </div>
      </div>

      {actionNotice && (
        <div className="pp-notice-banner" role="status">
          <span>
            <i className="bi bi-info-circle"></i> {actionNotice}
          </span>
          <button
            type="button"
            className="pp-notice-close"
            aria-label="Đóng thông báo"
            onClick={() => setActionNotice("")}
          >
            <i className="bi bi-x-lg"></i>
          </button>
        </div>
      )}

      <div className="pp-grid">
        {/* CỘT TRÁI */}
        <div className="pp-col">
          <section className="pp-card">
            <div className="pp-summary-top">
              <div className="pp-avatar-wrap">
                <div className="avatar xl">
                  {profile.avatar_url &&
                    failedAvatarUrl !== profile.avatar_url && (
                      <img
                        className="nav-avatar-img"
                        src={apiUrl(`/uploads/${profile.avatar_url}`)}
                        alt={profile.username}
                        onError={() => setFailedAvatarUrl(profile.avatar_url)}
                      />
                    )}
                </div>
                {profile.is_ready && <span className="pp-online-dot"></span>}
              </div>

              <div className="pp-member-name">{profile.username}</div>

              <div className="pp-pills-row">
                <span className="pp-role-pill">
                  <i className="bi bi-person-badge"></i>
                  <span>{profile.role === "admin" ? "Quản trị viên" : "Thành viên"}</span>
                </span>
                <span className="pp-rating-pill">
                  <i className="bi bi-star-fill"></i>
                  <span>
                    {profile.avg_rating != null
                      ? `${profile.avg_rating.toFixed(1)} / 5.0`
                      : "Chưa có đánh giá"}
                  </span>
                </span>
              </div>
            </div>

            <div className="pp-stats-box">
              <div className="pp-stats-headline">
                {profile.completed_jobs_count} việc đã hoàn thành •{" "}
                {profile.review_count} Đánh giá
              </div>

              <div className="pp-trust-row">
                <span className="pp-trust-text">
                  <i className="bi bi-star-fill"></i>
                  <strong>{profile.trust_score} / 100</strong> •{" "}
                  {getTrustLabel(profile.trust_score)}
                </span>
                <div className="pp-trust-bar-track">
                  <div
                    className="pp-trust-bar-fill"
                    style={{
                      width: `${Math.min(100, Math.max(0, profile.trust_score))}%`,
                    }}
                  ></div>
                </div>
              </div>

              <div
                className={`pp-ready-badge ${
                  profile.is_ready ? "ready" : "paused"
                }`}
              >
                <span className="pp-ready-dot"></span>
                <span>
                  {profile.is_ready
                    ? "Sẵn sàng nhận việc"
                    : "Đang tạm nghỉ nhận việc"}
                </span>
              </div>
            </div>

            <div className="pp-privacy-box">
              <div className="pp-privacy-title">
                <i className="bi bi-lock-fill"></i>
                <span>Bảo mật thông tin cá nhân</span>
              </div>
              <p className="pp-privacy-text">
                Địa chỉ cụ thể, Email và Số điện thoại được ẩn theo Cài đặt riêng
                tư của thành viên. Chỉ được chia sẻ sau khi chấp nhận lời mời
                làm việc (Job Request).
              </p>
            </div>
          </section>

          <section className="pp-card">
            <ul className="pp-bullets">
              <li>
                Hoạt động: Thành viên từ {formatMonthYearVi(profile.created_at)}
              </li>
              <li>
                Tỷ lệ hoàn thành công việc:{" "}
                {profile.completion_rate != null
                  ? `${profile.completion_rate}%`
                  : "Chưa có dữ liệu"}
              </li>
              <li>
                {profile.dispute_count === 0
                  ? "Không có tranh chấp / vi phạm"
                  : `Tranh chấp / vi phạm: ${profile.dispute_count} vụ`}
              </li>
            </ul>
          </section>
        </div>

        {/* CỘT PHẢI */}
        <div className="pp-col">
          <section className="pp-card">
            <h2 className="pp-card-title">Thông tin cơ bản</h2>

            <div className="pp-info-grid-4">
              <div className="pp-info-tile">
                <i className="bi bi-calendar3"></i>
                <div>
                  <div className="pp-info-label">Năm sinh</div>
                  <div className="pp-info-value">
                    {profile.birth_year != null
                      ? `${profile.birth_year}${
                          age && age > 0 ? ` (${age} tuổi)` : ""
                        }`
                      : "Chưa cập nhật"}
                  </div>
                </div>
              </div>

              <div className="pp-info-tile">
                <i className="bi bi-gender-ambiguous"></i>
                <div>
                  <div className="pp-info-label">Giới tính</div>
                  <div className="pp-info-value">
                    {profile.gender || "Chưa cập nhật"}
                  </div>
                </div>
              </div>

              <div className="pp-info-tile">
                <i className="bi bi-rulers"></i>
                <div>
                  <div className="pp-info-label">Chiều cao</div>
                  <div className="pp-info-value">
                    {profile.height != null
                      ? `${profile.height} cm`
                      : "Chưa cập nhật"}
                  </div>
                </div>
              </div>

              <div className="pp-info-tile">
                <i className="bi bi-bag-check"></i>
                <div>
                  <div className="pp-info-label">Cân nặng</div>
                  <div className="pp-info-value">
                    {profile.weight != null
                      ? `${profile.weight} kg`
                      : "Chưa cập nhật"}
                  </div>
                </div>
              </div>
            </div>

            <div className="pp-info-grid-2">
              <div className="pp-info-tile">
                <i className="bi bi-geo-alt"></i>
                <div>
                  <div className="pp-info-label">Khu vực hoạt động</div>
                  <div className="pp-info-value">
                    {profile.general_area
                      ? `${profile.general_area} (Chỉ hiển thị khu vực chung)`
                      : "Chưa cập nhật"}
                  </div>
                </div>
              </div>

              <div className="pp-info-tile">
                <i className="bi bi-people"></i>
                <div>
                  <div className="pp-info-label">Hình thức mong muốn</div>
                  <div className="pp-info-value">Công việc ca, việc casual</div>
                </div>
              </div>
            </div>
          </section>

          <section className="pp-card">
            <h2 className="pp-card-title">Giới thiệu bản thân</h2>
            <p className="pp-bio-text">
              {profile.description ||
                "Thành viên chưa cập nhật phần giới thiệu bản thân."}
            </p>
          </section>

          <section className="pp-card">
            <div className="pp-reviews-header">
              <h2 className="pp-card-title">
                Đánh giá từ nhà tuyển dụng ({profile.review_count} reviews)
              </h2>
              {profile.review_count > reviews.length && (
                <button
                  type="button"
                  className="pp-view-all-btn"
                  disabled={loadingAllReviews}
                  onClick={handleLoadAllReviews}
                >
                  <span>
                    {loadingAllReviews ? "Đang tải..." : "Xem tất cả"}
                  </span>
                  <i className="bi bi-chevron-right"></i>
                </button>
              )}
            </div>

            {reviews.length === 0 ? (
              <p className="pp-empty-text">Chưa có đánh giá nào.</p>
            ) : (
              <div className="pp-reviews-list">
                {reviews.map((rev) => {
                  const showReviewerImg =
                    rev.reviewer_avatar_url &&
                    failedReviewerAvatars[rev.reviewer_id] !==
                      rev.reviewer_avatar_url;

                  return (
                    <article key={rev.id} className="pp-review-item">
                      <div className="pp-review-top">
                        <div className="pp-reviewer">
                          <button
                            type="button"
                            className="pp-reviewer-btn"
                            onClick={() => navigate(`/users/${rev.reviewer_id}`)}
                          >
                            <span className="pp-reviewer-avatar">
                              {showReviewerImg ? (
                                <img
                                  src={apiUrl(
                                    `/uploads/${rev.reviewer_avatar_url}`
                                  )}
                                  alt={rev.reviewer_username}
                                  onError={() =>
                                    setFailedReviewerAvatars((prev) => ({
                                      ...prev,
                                      [rev.reviewer_id]: rev.reviewer_avatar_url,
                                    }))
                                  }
                                />
                              ) : (
                                getInitialLetter(rev.reviewer_username)
                              )}
                            </span>
                          </button>

                          <div>
                            <button
                              type="button"
                              className="pp-reviewer-btn"
                              onClick={() =>
                                navigate(`/users/${rev.reviewer_id}`)
                              }
                            >
                              <span className="pp-reviewer-name">
                                {rev.reviewer_username}{" "}
                                <span className="pp-reviewer-role">
                                  •{" "}
                                  {rev.reviewer_role === "admin"
                                    ? "Quản trị viên"
                                    : "Thành viên"}
                                </span>
                              </span>
                            </button>

                            <div className="pp-stars">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <i
                                  key={star}
                                  className={`bi ${
                                    star <= rev.rating
                                      ? "bi-star-fill"
                                      : "bi-star"
                                  }`}
                                ></i>
                              ))}
                              <span className="pp-stars-num">
                                {Number(rev.rating).toFixed(1)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <span className="pp-review-date">
                          {formatDateVi(rev.created_at)}
                        </span>
                      </div>

                      {rev.comment && (
                        <p className="pp-review-comment">{rev.comment}</p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {inviteModalOpen && (
        <JobRequestModal
          mode="invite"
          targetWorker={profile}
          onClose={() => setInviteModalOpen(false)}
          onSuccess={() => {
            setInviteModalOpen(false);
            setActionNotice(
              `Đã gửi lời mời nhận việc tới ${profile.username}!`
            );
          }}
        />
      )}
    </div>
  );
}
