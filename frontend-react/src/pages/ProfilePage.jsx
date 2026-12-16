import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useAuth } from "../context/auth-context.js";
import { apiFetch, apiUrl, parseApiError } from "../lib/api.js";
import "../styles/profile.css";

const DEFAULT_CENTER = [21.0285, 105.8542];

const PIN_ICON = L.divIcon({
  className: "profile-pin-marker",
  html: '<div class="profile-pin-dot"></div>',
  iconSize: [28, 28],
  iconAnchor: [14, 28],
});

function toFormState(profile) {
  return {
    username: profile.username ?? "",
    phone_number: profile.phone_number ?? "",
    gender: profile.gender ?? "",
    birth_year: profile.birth_year != null ? String(profile.birth_year) : "",
    height: profile.height != null ? String(profile.height) : "",
    weight: profile.weight != null ? String(profile.weight) : "",
    description: profile.description ?? "",
    address: profile.address ?? "",
    avatar_url: profile.avatar_url ?? "",
    is_ready: profile.is_ready ?? true,
    last_lat: profile.last_lat ?? null,
    last_lng: profile.last_lng ?? null,
  };
}

function formatRelativeVi(isoDate) {
  const diffSec = Math.max(
    0,
    Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000)
  );
  if (diffSec < 60) return "Vừa xong";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  return `${days} ngày trước`;
}

function getTrustCaption(score) {
  if (score >= 80) return "Mức độ tin cậy cao";
  if (score >= 50) return "Mức độ tin cậy tốt";
  return "Cần hoàn thiện hồ sơ & tăng uy tín";
}

function getProviderLabel(profile) {
  if (profile.auth_provider === "google" && profile.has_password) {
    return "Google / Local";
  }
  return profile.auth_provider === "google" ? "Google" : "Email / Local";
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const { updateUser, logoutAll } = useAuth();

  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  const [banner, setBanner] = useState(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    current_password: "",
    new_password: "",
    confirm_password: "",
  });
  const [passwordError, setPasswordError] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);

  const fileInputRef = useRef(null);
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);

  useEffect(() => {
    let active = true;

    Promise.all([apiFetch("/api/users/me"), apiFetch("/api/auth/sessions")])
      .then(async ([profileRes, sessionsRes]) => {
        if (!active) return;
        if (!profileRes.ok) {
          throw new Error(
            await parseApiError(profileRes, "Không thể tải thông tin trang cá nhân")
          );
        }
        const profileData = await profileRes.json();
        const sessionsData = sessionsRes.ok ? await sessionsRes.json() : [];
        if (!active) return;
        setProfile(profileData);
        setForm(toFormState(profileData));
        setSessions(Array.isArray(sessionsData) ? sessionsData : []);
      })
      .catch((err) => {
        if (!active) return;
        setBanner({ type: "error", text: err.message || "Lỗi tải dữ liệu" });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Initialize Leaflet map once profile form mounts
  useEffect(() => {
    if (!form || !mapContainerRef.current || mapRef.current) return;

    const hasCoords = form.last_lat != null && form.last_lng != null;
    const center = hasCoords
      ? [form.last_lat, form.last_lng]
      : DEFAULT_CENTER;

    const map = L.map(mapContainerRef.current, {
      center,
      zoom: hasCoords ? 14 : 12,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
    }).addTo(map);

    const placePin = (lat, lng) => {
      if (!markerRef.current) {
        markerRef.current = L.marker([lat, lng], {
          icon: PIN_ICON,
          draggable: true,
        }).addTo(map);
        markerRef.current.on("dragend", (event) => {
          const pos = event.target.getLatLng();
          setForm((prev) =>
            prev
              ? {
                  ...prev,
                  last_lat: Number(pos.lat.toFixed(6)),
                  last_lng: Number(pos.lng.toFixed(6)),
                }
              : prev
          );
        });
      } else {
        markerRef.current.setLatLng([lat, lng]);
      }

      if (!circleRef.current) {
        circleRef.current = L.circle([lat, lng], {
          radius: 750,
          color: "#f97316",
          weight: 1.5,
          fillColor: "#fb923c",
          fillOpacity: 0.22,
        }).addTo(map);
      } else {
        circleRef.current.setLatLng([lat, lng]);
      }
    };

    if (hasCoords) {
      placePin(form.last_lat, form.last_lng);
    }

    map.on("click", (event) => {
      const lat = Number(event.latlng.lat.toFixed(6));
      const lng = Number(event.latlng.lng.toFixed(6));
      placePin(lat, lng);
      setForm((prev) =>
        prev ? { ...prev, last_lat: lat, last_lng: lng } : prev
      );
    });

    mapRef.current = { map, placePin };
    const timer = setTimeout(() => map.invalidateSize(), 60);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // Only mount/unmount when form readiness transitions from null -> object
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(form)]);

  // Keep map pin/circle synchronized when GPS button or Reset updates coords
  const formLat = form?.last_lat ?? null;
  const formLng = form?.last_lng ?? null;
  useEffect(() => {
    if (!mapRef.current) return;
    if (formLat != null && formLng != null) {
      mapRef.current.placePin(formLat, formLng);
      mapRef.current.map.panTo([formLat, formLng]);
    } else {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      if (circleRef.current) {
        circleRef.current.remove();
        circleRef.current = null;
      }
    }
  }, [formLat, formLng]);

  useEffect(() => {
    if (!passwordModalOpen) return undefined;
    const handleKey = (e) => {
      if (e.key === "Escape") setPasswordModalOpen(false);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [passwordModalOpen]);

  const initialFormJson = useMemo(
    () => (profile ? JSON.stringify(toFormState(profile)) : ""),
    [profile]
  );
  const hasChanges = useMemo(
    () => (form ? JSON.stringify(form) !== initialFormJson : false),
    [form, initialFormJson]
  );

  const handleFieldChange = (field, value) => {
    setForm((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const handleCancel = () => {
    if (!profile) return;
    setForm(toFormState(profile));
    setBanner(null);
  };

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const ALLOWED_AVATAR_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"]);
const ALLOWED_AVATAR_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

function getAvatarExt(name) {
  const idx = String(name || "").lastIndexOf(".");
  return idx >= 0 ? String(name).slice(idx).toLowerCase() : "";
}

  const handleAvatarSelected = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const ext = getAvatarExt(file.name);
    const mime = String(file.type || "").toLowerCase();
    if (!ALLOWED_AVATAR_EXTS.has(ext) && !ALLOWED_AVATAR_MIMES.has(mime)) {
      setBanner({
        type: "error",
        text: "Ảnh đại diện chỉ chấp nhận .jpg, .png, .webp hoặc .heic (iPhone).",
      });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setBanner({
        type: "error",
        text: "Ảnh đại diện vượt quá giới hạn 5 MB.",
      });
      return;
    }

    setUploadingAvatar(true);
    setBanner(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await apiFetch("/api/uploads/avatar", {
        method: "POST",
        body,
      });
      if (!res.ok) {
        throw new Error(
          await parseApiError(res, "Không thể tải lên ảnh đại diện")
        );
      }
      const data = await res.json();
      setForm((prev) =>
        prev ? { ...prev, avatar_url: data.item?.path || "" } : prev
      );
      setBanner({
        type: "success",
        text: "Đã tải ảnh đại diện mới. Nhấn \"Lưu thay đổi\" để cập nhật hồ sơ.",
      });
    } catch (err) {
      setBanner({
        type: "error",
        text: err.message || "Tải ảnh đại diện thất bại",
      });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleLocateGps = () => {
    if (!navigator.geolocation) {
      setBanner({
        type: "error",
        text: "Trình duyệt không hỗ trợ định vị GPS.",
      });
      return;
    }

    setLocatingGps(true);
    setBanner(null);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        setForm((prev) =>
          prev ? { ...prev, last_lat: lat, last_lng: lng } : prev
        );
        mapRef.current?.map.setView([lat, lng], 15);

        try {
          const geoRes = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
            { headers: { "Accept-Language": "vi" } }
          );
          if (geoRes.ok) {
            const geo = await geoRes.json();
            if (geo?.display_name) {
              setForm((prev) =>
                prev ? { ...prev, address: geo.display_name.slice(0, 255) } : prev
              );
            }
          }
        } catch {
          // Coordinates updated even if reverse geocoding fails
        } finally {
          setLocatingGps(false);
        }
      },
      () => {
        setLocatingGps(false);
        setBanner({
          type: "error",
          text: "Không thể truy cập GPS. Bạn có thể chọn trực tiếp vị trí trên bản đồ.",
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSave = async (e) => {
    e?.preventDefault();
    if (!form || saving) return;

    const trimmedName = form.username.trim();
    if (!trimmedName) {
      setBanner({ type: "error", text: "Tên người dùng không được để trống." });
      return;
    }

    setSaving(true);
    setBanner(null);
    try {
      const payload = {
        username: trimmedName,
        phone_number: form.phone_number.trim() || null,
        gender: form.gender || null,
        birth_year: form.birth_year ? Number(form.birth_year) : null,
        height: form.height ? Number(form.height) : null,
        weight: form.weight ? Number(form.weight) : null,
        address: form.address.trim() || null,
        description: form.description.trim() || null,
        avatar_url: form.avatar_url || null,
        is_ready: Boolean(form.is_ready),
        last_lat: form.last_lat,
        last_lng: form.last_lng,
      };

      const res = await apiFetch("/api/users/me", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(
          await parseApiError(res, "Không thể lưu cập nhật trang cá nhân")
        );
      }

      const updated = await res.json();
      setProfile(updated);
      setForm(toFormState(updated));
      updateUser({
        username: updated.username,
        avatar_url: updated.avatar_url,
      });
      setBanner({
        type: "success",
        text: "Đã lưu thay đổi trang cá nhân thành công.",
      });
    } catch (err) {
      setBanner({
        type: "error",
        text: err.message || "Lưu thay đổi thất bại",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePasswordSubmit = async (e) => {
    e.preventDefault();
    if (!profile || changingPassword) return;
    setPasswordError("");

    if (profile.has_password && !passwordForm.current_password) {
      setPasswordError("Vui lòng nhập mật khẩu hiện tại.");
      return;
    }
    if (passwordForm.new_password.length < 8) {
      setPasswordError("Mật khẩu mới phải có ít nhất 8 ký tự.");
      return;
    }
    if (passwordForm.new_password !== passwordForm.confirm_password) {
      setPasswordError("Xác nhận mật khẩu mới chưa khớp.");
      return;
    }

    setChangingPassword(true);
    try {
      const res = await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: profile.has_password
            ? passwordForm.current_password
            : null,
          new_password: passwordForm.new_password,
        }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không thể cập nhật mật khẩu"));
      }
      const data = await res.json();
      setProfile((prev) => (prev ? { ...prev, has_password: true } : prev));
      setPasswordModalOpen(false);
      setPasswordForm({
        current_password: "",
        new_password: "",
        confirm_password: "",
      });

      const sessRes = await apiFetch("/api/auth/sessions");
      if (sessRes.ok) {
        setSessions(await sessRes.json());
      }

      setBanner({
        type: "success",
        text: data.message || "Đã cập nhật mật khẩu bảo mật.",
      });
    } catch (err) {
      setPasswordError(err.message || "Đổi mật khẩu thất bại");
    } finally {
      setChangingPassword(false);
    }
  };

  const handleLogoutAll = async () => {
    if (loggingOutAll) return;
    setLoggingOutAll(true);
    try {
      await logoutAll();
      navigate("/login", { replace: true });
    } catch (err) {
      setBanner({
        type: "error",
        text: err.message || "Không thể đăng xuất tất cả thiết bị",
      });
      setConfirmLogoutAll(false);
      setLoggingOutAll(false);
    }
  };

  if (loading) {
    return (
      <section className="profile-section-card">
        <p className="author-sub">Đang tải thông tin trang cá nhân...</p>
      </section>
    );
  }

  if (!profile || !form) {
    return (
      <section className="profile-section-card">
        <div className="profile-banner error">
          <i className="bi bi-exclamation-circle"></i>
          <span>{banner?.text || "Không tìm thấy hồ sơ người dùng."}</span>
        </div>
      </section>
    );
  }

  return (
    <div className="profile-page">
      <div className="profile-page-header">
        <div>
          <h1 className="profile-page-title">Cập nhật trang cá nhân</h1>
          <p className="profile-breadcrumb">Cài đặt / Hồ sơ</p>
        </div>

        <div className="profile-header-actions">
          <button
            type="button"
            className="profile-btn-secondary"
            onClick={handleCancel}
            disabled={!hasChanges || saving}
          >
            Hủy bỏ
          </button>
          <button
            type="submit"
            form="profile-update-form"
            className="profile-btn-primary"
            disabled={!hasChanges || saving}
          >
            {saving ? "Đang lưu..." : "Lưu thay đổi"}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`profile-banner ${banner.type}`} role="status">
          <i
            className={`bi ${
              banner.type === "success"
                ? "bi-check-circle-fill"
                : "bi-exclamation-triangle-fill"
            }`}
          ></i>
          <span>{banner.text}</span>
        </div>
      )}

      <form
        id="profile-update-form"
        className="profile-grid"
        onSubmit={handleSave}
      >
        {/* CỘT TRÁI */}
        <div className="profile-col">
          <section className="profile-section-card">
            <h2 className="profile-section-title">Hồ sơ cá nhân</h2>

            <div className="profile-avatar-block">
              <div className="profile-avatar-wrap">
                <div className="avatar xl">
                  {form.avatar_url && (
                    <img
                      className="nav-avatar-img"
                      src={apiUrl(`/uploads/${form.avatar_url}`)}
                      alt={form.username || "Avatar"}
                    />
                  )}
                </div>
                <button
                  type="button"
                  className="profile-avatar-cam-btn"
                  aria-label="Đổi ảnh đại diện"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingAvatar}
                >
                  <i className="bi bi-camera-fill"></i>
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                hidden
                onChange={handleAvatarSelected}
              />

              <button
                type="button"
                className="profile-change-avatar-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingAvatar}
              >
                {uploadingAvatar ? "Đang tải ảnh..." : "Đổi ảnh đại diện"}
              </button>

              <div className="profile-display-name">
                {form.username || profile.username}
              </div>

              <div className="profile-badges-row">
                <span
                  className={`profile-status-pill ${
                    form.is_ready ? "ready" : "paused"
                  }`}
                >
                  <span className="profile-status-dot"></span>
                  {form.is_ready ? "Đang hoạt động" : "Tạm nghỉ nhận việc"}
                </span>
                <span className="profile-provider-pill">
                  {getProviderLabel(profile)}
                </span>
              </div>
            </div>

            <div className="trust-box">
              <div className="trust-header">
                <span className="trust-label">Điểm uy tín</span>
                <span className="trust-score-val">
                  <i className="bi bi-star-fill"></i>
                  <strong>{profile.trust_score}</strong> / 100
                </span>
              </div>
              <div className="trust-bar-track">
                <div
                  className="trust-bar-fill"
                  style={{
                    width: `${Math.min(100, Math.max(0, profile.trust_score))}%`,
                  }}
                ></div>
              </div>
              <p className="trust-caption">
                {getTrustCaption(profile.trust_score)}
              </p>
            </div>

            <div
              className={`ready-toggle-card ${form.is_ready ? "" : "off"}`}
            >
              <div>
                <div className="ready-toggle-title">
                  Sẵn sàng nhận việc ngay
                </div>
                <p className="ready-toggle-sub">
                  Nhận thông báo việc tuyển gấp quanh vị trí của bạn
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.is_ready}
                aria-label="Sẵn sàng nhận việc ngay"
                className={`profile-switch ${form.is_ready ? "on" : ""}`}
                onClick={() => handleFieldChange("is_ready", !form.is_ready)}
              >
                <span className="profile-switch-thumb"></span>
              </button>
            </div>
          </section>

          <section className="profile-section-card">
            <h2 className="profile-section-title">
              Bảo mật & Phiên đăng nhập
            </h2>

            <button
              type="button"
              className="security-action-row"
              onClick={() => {
                setPasswordError("");
                setPasswordModalOpen(true);
              }}
            >
              <span className="security-action-left">
                <i className="bi bi-key"></i>
                <span>
                  {profile.has_password
                    ? "Đổi mật khẩu"
                    : "Tạo mật khẩu đăng nhập"}
                </span>
              </span>
              <i className="bi bi-chevron-right"></i>
            </button>

            <div className="sessions-list">
              {sessions.length === 0 ? (
                <p className="sessions-empty">
                  Chưa ghi nhận phiên đăng nhập nào.
                </p>
              ) : (
                sessions.map((session, index) => (
                  <div key={session.id} className="session-item">
                    <div className="session-item-left">
                      <i
                        className={`bi ${
                          session.is_current
                            ? "bi-laptop"
                            : "bi-shield-check"
                        }`}
                      ></i>
                      <span>
                        {session.is_current ? (
                          <>
                            Phiên hiện tại •{" "}
                            <span className="session-current-tag">
                              Đang hoạt động
                            </span>
                          </>
                        ) : (
                          <>
                            Phiên đăng nhập #{index + 1} •{" "}
                            <span className="session-time-tag">
                              {formatRelativeVi(session.created_at)}
                            </span>
                          </>
                        )}
                      </span>
                    </div>
                    {session.is_current && (
                      <span
                        className="session-active-dot"
                        title="Phiên hiện tại"
                      ></span>
                    )}
                  </div>
                ))
              )}
            </div>

            {confirmLogoutAll ? (
              <div className="logout-all-confirm">
                <div>
                  Bạn sẽ bị đăng xuất khỏi thiết bị này và tất cả thiết bị khác.
                </div>
                <div className="logout-all-confirm-actions">
                  <button
                    type="button"
                    className="logout-all-confirm-btn cancel"
                    onClick={() => setConfirmLogoutAll(false)}
                    disabled={loggingOutAll}
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    className="logout-all-confirm-btn danger"
                    onClick={handleLogoutAll}
                    disabled={loggingOutAll}
                  >
                    {loggingOutAll ? "Đang xử lý..." : "Xác nhận đăng xuất"}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="logout-all-btn"
                onClick={() => setConfirmLogoutAll(true)}
              >
                Đăng xuất tất cả thiết bị
              </button>
            )}
          </section>
        </div>

        {/* CỘT PHẢI */}
        <div className="profile-col">
          <section className="profile-section-card">
            <h2 className="profile-section-title">Thông tin cá nhân & Hồ sơ</h2>

            <div className="profile-form-row-3">
              <div className="profile-field">
                <label htmlFor="profile-username">Tên người dùng</label>
                <input
                  id="profile-username"
                  type="text"
                  maxLength={50}
                  className="profile-input"
                  value={form.username}
                  onChange={(e) =>
                    handleFieldChange("username", e.target.value)
                  }
                  placeholder="Nhập họ tên hiển thị"
                />
              </div>

              <div className="profile-field">
                <label htmlFor="profile-email">Email</label>
                <div className="profile-input-wrap">
                  <input
                    id="profile-email"
                    type="email"
                    className="profile-input locked"
                    value={profile.email}
                    readOnly
                    disabled
                    aria-describedby="profile-email-note"
                  />
                  <i
                    className="bi bi-check-circle-fill profile-email-verified"
                    title="Email đã xác thực và cố định"
                  ></i>
                </div>
                <span id="profile-email-note" className="profile-field-hint">
                  Email tài khoản không thể chỉnh sửa
                </span>
              </div>

              <div className="profile-field">
                <label htmlFor="profile-phone">Số điện thoại</label>
                <input
                  id="profile-phone"
                  type="tel"
                  maxLength={20}
                  className="profile-input"
                  value={form.phone_number}
                  onChange={(e) =>
                    handleFieldChange("phone_number", e.target.value)
                  }
                  placeholder="VD: 0912 345 678"
                />
              </div>
            </div>

            <div className="profile-form-row-4">
              <div className="profile-field">
                <label htmlFor="profile-gender">Giới tính</label>
                <select
                  id="profile-gender"
                  className="profile-select"
                  value={form.gender}
                  onChange={(e) => handleFieldChange("gender", e.target.value)}
                >
                  <option value="">-- Chọn --</option>
                  <option value="Nam">Nam</option>
                  <option value="Nữ">Nữ</option>
                  <option value="Khác">Khác</option>
                </select>
              </div>

              <div className="profile-field">
                <label htmlFor="profile-birth-year">Năm sinh</label>
                <input
                  id="profile-birth-year"
                  type="number"
                  min={1940}
                  max={2015}
                  className="profile-input"
                  value={form.birth_year}
                  onChange={(e) =>
                    handleFieldChange("birth_year", e.target.value)
                  }
                  placeholder="VD: 2005"
                />
              </div>

              <div className="profile-field">
                <label htmlFor="profile-height">Chiều cao (cm)</label>
                <input
                  id="profile-height"
                  type="number"
                  step="0.1"
                  min={100}
                  max={250}
                  className="profile-input"
                  value={form.height}
                  onChange={(e) => handleFieldChange("height", e.target.value)}
                  placeholder="VD: 172"
                />
              </div>

              <div className="profile-field">
                <label htmlFor="profile-weight">Cân nặng (kg)</label>
                <input
                  id="profile-weight"
                  type="number"
                  step="0.1"
                  min={25}
                  max={250}
                  className="profile-input"
                  value={form.weight}
                  onChange={(e) => handleFieldChange("weight", e.target.value)}
                  placeholder="VD: 65"
                />
              </div>
            </div>

            <div className="profile-field">
              <label htmlFor="profile-description">Giới thiệu bản thân</label>
              <textarea
                id="profile-description"
                rows={3}
                maxLength={2000}
                className="profile-textarea"
                value={form.description}
                onChange={(e) =>
                  handleFieldChange("description", e.target.value)
                }
                placeholder="Giới thiệu kinh nghiệm làm việc, kỹ năng nổi bật, phương tiện di chuyển..."
              />
            </div>
          </section>

          <section className="profile-section-card">
            <h2 className="profile-section-title">Địa chỉ & Vị trí GPS</h2>

            <div className="profile-field">
              <label htmlFor="profile-address">Địa chỉ hiện tại</label>
              <div className="gps-address-row">
                <input
                  id="profile-address"
                  type="text"
                  maxLength={255}
                  className="profile-input"
                  value={form.address}
                  onChange={(e) => handleFieldChange("address", e.target.value)}
                  placeholder="Nhập địa chỉ hoặc bấm Cập nhật GPS"
                />
                <button
                  type="button"
                  className="gps-locate-btn"
                  onClick={handleLocateGps}
                  disabled={locatingGps}
                >
                  <i className="bi bi-crosshair"></i>
                  <span>{locatingGps ? "Đang lấy GPS..." : "Cập nhật GPS"}</span>
                </button>
              </div>
            </div>

            <div className="profile-map-shell">
              <div ref={mapContainerRef} className="profile-map-canvas"></div>
              <div className="profile-map-zoom">
                <button
                  type="button"
                  aria-label="Phóng to bản đồ"
                  onClick={() => mapRef.current?.map.zoomIn()}
                >
                  +
                </button>
                <button
                  type="button"
                  aria-label="Thu nhỏ bản đồ"
                  onClick={() => mapRef.current?.map.zoomOut()}
                >
                  -
                </button>
              </div>
            </div>

            <p className="profile-coords-line">
              {form.last_lat != null && form.last_lng != null
                ? `Tọa độ gần nhất: Lat ${Number(form.last_lat).toFixed(6)} | Lng ${Number(form.last_lng).toFixed(6)}`
                : "Chưa có tọa độ GPS — bấm lên bản đồ hoặc dùng \"Cập nhật GPS\"."}
            </p>
          </section>
        </div>
      </form>

      {passwordModalOpen && (
        <div
          className="profile-modal-backdrop"
          onClick={() => setPasswordModalOpen(false)}
        >
          <div
            className="profile-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="password-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="profile-modal-header">
              <h3 id="password-modal-title">
                {profile.has_password
                  ? "Đổi mật khẩu"
                  : "Tạo mật khẩu đăng nhập"}
              </h3>
              <button
                type="button"
                className="profile-modal-close"
                aria-label="Đóng"
                onClick={() => setPasswordModalOpen(false)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            <form
              className="profile-modal-form"
              onSubmit={handleChangePasswordSubmit}
            >
              {!profile.has_password && (
                <p className="profile-modal-note">
                  Tài khoản đang đăng nhập bằng Google. Tạo mật khẩu giúp bạn
                  đăng nhập bằng cả Email + Mật khẩu hoặc Google.
                </p>
              )}

              {profile.has_password && (
                <div className="profile-field">
                  <label htmlFor="pwd-current">Mật khẩu hiện tại</label>
                  <input
                    id="pwd-current"
                    type="password"
                    className="profile-input"
                    value={passwordForm.current_password}
                    onChange={(e) =>
                      setPasswordForm((prev) => ({
                        ...prev,
                        current_password: e.target.value,
                      }))
                    }
                    autoComplete="current-password"
                    required
                  />
                </div>
              )}

              <div className="profile-field">
                <label htmlFor="pwd-new">Mật khẩu mới</label>
                <input
                  id="pwd-new"
                  type="password"
                  className="profile-input"
                  value={passwordForm.new_password}
                  onChange={(e) =>
                    setPasswordForm((prev) => ({
                      ...prev,
                      new_password: e.target.value,
                    }))
                  }
                  placeholder="Tối thiểu 8 ký tự"
                  autoComplete="new-password"
                  required
                />
              </div>

              <div className="profile-field">
                <label htmlFor="pwd-confirm">Nhập lại mật khẩu mới</label>
                <input
                  id="pwd-confirm"
                  type="password"
                  className="profile-input"
                  value={passwordForm.confirm_password}
                  onChange={(e) =>
                    setPasswordForm((prev) => ({
                      ...prev,
                      confirm_password: e.target.value,
                    }))
                  }
                  autoComplete="new-password"
                  required
                />
              </div>

              {passwordError && (
                <div className="profile-banner error">{passwordError}</div>
              )}

              <div className="profile-modal-footer">
                <button
                  type="button"
                  className="profile-btn-secondary"
                  onClick={() => setPasswordModalOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="profile-btn-primary"
                  disabled={changingPassword}
                >
                  {changingPassword ? "Đang cập nhật..." : "Xác nhận"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
