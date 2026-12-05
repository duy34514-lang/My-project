import { NavLink } from "react-router-dom";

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
    label: "Công việc đang ứng tuyển",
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
    badge: 3,
  },
];

export default function Sidebar({ user }) {
  const navClass = ({ isActive }) =>
    isActive ? "sidebar-link active" : "sidebar-link";

  return (
    <aside className="sidebar">
      <div className="profile-card">
        <div className="avatar lg"></div>
        <div className="profile-info">
          <h3>{user.name}</h3>
          <span className="role-tag">{user.role}</span>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Menu cá nhân">
        {MENU_ITEMS.map((item) => (
          <NavLink key={item.to} to={item.to} className={navClass}>
            <i className={`bi ${item.icon} s-ico ${item.color}`}></i>
            <span>{item.label}</span>
            {item.badge && (
              <span className="invite-badges">
                <span className="invite-dot"></span>
                <span className="invite-count">{item.badge}</span>
              </span>
            )}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
