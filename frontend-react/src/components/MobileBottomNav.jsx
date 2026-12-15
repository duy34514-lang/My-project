import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { apiFetch } from "../lib/api.js";

const MOBILE_TABS = [
  { to: "/", icon: "bi-house-door-fill", label: "Trang chủ", end: true },
  { to: "/applied", icon: "bi-briefcase-fill", label: "Đang làm" },
  {
    to: "/invites",
    icon: "bi-envelope-fill",
    label: "Lời mời",
    hasBadge: true,
  },
  { to: "/wallet", icon: "bi-wallet2", label: "Ví tiền" },
  { to: "/history", icon: "bi-clock-history", label: "Lịch sử" },
];

export default function MobileBottomNav({ user, hidden = false }) {
  const [inviteBadgeCount, setInviteBadgeCount] = useState(0);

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

  if (hidden) return null;

  return (
    <nav className="mobile-bottom-nav" aria-label="Điều hướng di động">
      {MOBILE_TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={Boolean(tab.end)}
          className={({ isActive }) =>
            isActive ? "mbn-item active" : "mbn-item"
          }
        >
          <span className="mbn-ico-wrap">
            <i className={`bi ${tab.icon}`}></i>
            {tab.hasBadge && inviteBadgeCount > 0 && (
              <span className="mbn-badge">
                {inviteBadgeCount > 99 ? "99+" : inviteBadgeCount}
              </span>
            )}
          </span>
          <span className="mbn-label">{tab.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
