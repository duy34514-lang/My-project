import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { apiUrl } from "../lib/api.js";
import NotificationBell from "./NotificationBell.jsx";

export default function TopNavbar({
  user,
  keyword,
  onKeywordChange,
  onLogout,
  unreadChatCount = 0,
  adminBadgeCount = 0,
}) {
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const lastScrollY = useRef(0);
  const searchInputRef = useRef(null);
  const mobileMenuRef = useRef(null);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const onPointerDown = (e) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target)) {
        setMobileMenuOpen(false);
      }
    };
    const onEsc = (e) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const handleScroll = () => {
      const currentY = window.scrollY;
      const delta = currentY - lastScrollY.current;

      setScrolled(currentY > 10);

      if (currentY <= 40 || document.activeElement === searchInputRef.current) {
        setHidden(false);
      } else if (delta > 6) {
        // Lăn xuống đọc bài -> ẩn thanh navbar
        setHidden(true);
      } else if (delta < -6) {
        // Lăn ngược lên -> hiện ngay thanh navbar để tìm kiếm
        setHidden(false);
      }

      lastScrollY.current = currentY;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const headerClass = [
    "top-navbar",
    hidden ? "navbar-hidden" : "",
    scrolled ? "navbar-scrolled" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      {/* 1. Góc trên trái: Logo khối 3D */}
      <Link to="/" className="brand-cell" aria-label="Trang chủ">
        <div className="cube-logo" aria-label="Logo">
          <span className="face-top"></span>
          <span className="face-left"></span>
          <span className="face-right"></span>
        </div>
      </Link>

      {/* 2. Thanh điều hướng trên cùng */}
      <header className={headerClass}>
        <Link to="/" className="mobile-brand-logo" aria-label="Trang chủ">
          <div className="cube-logo sm">
            <span className="face-top"></span>
            <span className="face-left"></span>
            <span className="face-right"></span>
          </div>
        </Link>

        <NavLink to="/" end className="icon-btn desktop-home-btn" aria-label="Trang chủ">
          <i className="bi bi-house-door"></i>
        </NavLink>

        <div className="search-box">
          <i className="bi bi-search"></i>
          <input
            ref={searchInputRef}
            type="search"
            placeholder="Tìm kiếm nhanh"
            aria-label="Tìm kiếm nhanh"
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
          />
        </div>

        <div className="navbar-actions">
          <NavLink to="/chat" className="icon-btn" aria-label="Tin nhắn">
            <i className="bi bi-chat-left-text"></i>
            {unreadChatCount > 0 && (
              <span className="notify-count">
                {unreadChatCount > 99 ? "99+" : unreadChatCount}
              </span>
            )}
          </NavLink>

          <NotificationBell />

          <NavLink
            to="/profile"
            className={({ isActive }) =>
              isActive
                ? "top-user-wrap top-user-link desktop-only-nav active"
                : "top-user-wrap top-user-link desktop-only-nav"
            }
            title={user?.username ? `${user.username} • Trang cá nhân` : "Trang cá nhân"}
            aria-label="Cập nhật trang cá nhân"
          >
            <div className="avatar sm">
              {user?.avatar_url && (
                <img
                  className="nav-avatar-img"
                  src={apiUrl(`/uploads/${user.avatar_url}`)}
                  alt={user?.username || "Avatar"}
                />
              )}
            </div>
            <span className="notify-dot"></span>
          </NavLink>

          <div ref={mobileMenuRef} className="mobile-avatar-menu-wrap">
            <button
              type="button"
              className="top-user-wrap mobile-avatar-btn"
              aria-label="Menu tài khoản"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              <div className="avatar sm">
                {user?.avatar_url && (
                  <img
                    className="nav-avatar-img"
                    src={apiUrl(`/uploads/${user.avatar_url}`)}
                    alt={user?.username || "Avatar"}
                  />
                )}
              </div>
              <span className="notify-dot"></span>
            </button>

            {mobileMenuOpen && (
              <div className="mobile-user-dropdown" role="menu">
                <div className="mud-header">
                  <strong>{user?.username || "Người dùng"}</strong>
                  <span>{user?.role === "admin" ? "Quản trị viên" : "Thành viên"}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate("/profile");
                  }}
                >
                  <i className="bi bi-person-circle"></i> Trang cá nhân
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate("/saved");
                  }}
                >
                  <i className="bi bi-bookmark-fill" style={{ color: "#f97316" }}></i> Tin đã lưu
                </button>
                {user?.role === "admin" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      navigate("/admin");
                    }}
                  >
                    <i className="bi bi-shield-lock-fill" style={{ color: "#ea580c" }}></i>{" "}
                    Quản trị / Admin
                    {adminBadgeCount > 0 && (
                      <span
                        className="notif-unread-pill"
                        style={{ marginLeft: "auto" }}
                      >
                        {adminBadgeCount > 99 ? "99+" : adminBadgeCount}
                      </span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className="mud-logout"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onLogout?.();
                  }}
                >
                  <i className="bi bi-box-arrow-right"></i> Đăng xuất
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="icon-btn desktop-only-nav"
            onClick={onLogout}
            title="Đăng xuất"
            aria-label="Đăng xuất"
          >
            <i className="bi bi-box-arrow-right"></i>
          </button>
        </div>
      </header>
    </>
  );
}
