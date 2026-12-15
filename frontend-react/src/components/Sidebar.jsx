import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { apiFetch, apiUrl } from "../lib/api.js";
import { useChat } from "../context/chat-context.js";
import "../styles/profile.css";

const MENU_ITEMS = [
  { to: "/saved", icon: "bi-bookmark-fill", color: "orange", label: "Đã lưu" },
  {
    to: "/wallet",
    icon: "bi-wallet2",
    color: "orange",
    label: "Ví tiền/thanh toán",
  },
  {
    to: "/applied",
    icon: "bi-briefcase-fill",
    color: "blue",
    label: "Công việc đang Ứng/Tuyển",
  },
  {
    to: "/history",
    icon: "bi-clock-history",
    color: "green",
    label: "Lịch sử làm việc",
  },
  {
    to: "/invites",
    icon: "bi-envelope-plus-fill",
    color: "blue",
    label: "Lời mời",
    hasDynamicBadge: true,
  },
];

export default function Sidebar({ user }) {
  const [inviteBadgeCount, setInviteBadgeCount] = useState(0);
  const { adminBadgeCount } = useChat();

  useEffect(() => {
    if (!user?.id) return undefined;
    let active = true;

    const loadSummary = () => {
      apiFetch("/api/job-requests/summary")
        .then(async (res) => {
          if (!active || !res.ok) return;
          const data = await res.json();
          if (active) setInviteBadgeCount(Number(data?.badge_total || 0));
        })
        .catch(() => {});
    };

    loadSummary();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") loadSummary();
    };
    window.addEventListener("job-requests-updated", loadSummary);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      active = false;
      window.removeEventListener("job-requests-updated", loadSummary);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [user?.id]);

  const navClass = ({ isActive }) =>
    isActive ? "sidebar-link active" : "sidebar-link";
  const profileClass = ({ isActive }) =>
    isActive ? "profile-card profile-card-link active" : "profile-card profile-card-link";
  const roleLabel = user?.role === "admin" ? "Quản trị viên" : "Thành viên";

  return (
    <aside className="sidebar">
      <NavLink to="/profile" className={profileClass} title="Cập nhật trang cá nhân">
        <div className="avatar lg">
          {user?.avatar_url && (
            <img
              className="nav-avatar-img"
              src={apiUrl(`/uploads/${user.avatar_url}`)}
              alt={user?.username || "Avatar"}
            />
          )}
        </div>
        <div className="profile-info">
          <h3>{user?.username || "Người dùng"}</h3>
          <span className="role-tag">{roleLabel}</span>
        </div>
      </NavLink>

      <nav className="sidebar-nav" aria-label="Menu cá nhân">
        {MENU_ITEMS.map((item) => {
          const badgeVal = item.hasDynamicBadge ? inviteBadgeCount : 0;
          return (
            <NavLink key={item.to} to={item.to} className={navClass}>
              <i className={`bi ${item.icon} s-ico ${item.color}`}></i>
              <span>{item.label}</span>
              {badgeVal > 0 && (
                <span className="invite-badges">
                  <span className="invite-dot"></span>
                  <span className="invite-count">{badgeVal}</span>
                </span>
              )}
            </NavLink>
          );
        })}

        {user?.role === "admin" && (
          <NavLink to="/admin" className={navClass}>
            <i className="bi bi-shield-lock-fill s-ico orange"></i>
            <span>Quản trị / Admin</span>
            {adminBadgeCount > 0 && (
              <span className="invite-badges">
                <span className="invite-dot"></span>
                <span className="invite-count">
                  {adminBadgeCount > 99 ? "99+" : adminBadgeCount}
                </span>
              </span>
            )}
          </NavLink>
        )}
      </nav>
    </aside>
  );
}
