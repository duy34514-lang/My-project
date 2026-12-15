const EVENT_META = {
  job_apply: { icon: "bi-person-plus-fill", tone: "blue" },
  job_invite: { icon: "bi-envelope-paper-fill", tone: "orange" },
  job_accepted: { icon: "bi-check-circle-fill", tone: "green" },
  job_rejected: { icon: "bi-x-circle-fill", tone: "red" },
  job_cancelled: { icon: "bi-slash-circle-fill", tone: "slate" },
  standby_promoted: { icon: "bi-arrow-up-circle-fill", tone: "orange" },
  shift_moving: { icon: "bi-geo-alt-fill", tone: "blue" },
  shift_checkin: { icon: "bi-camera-fill", tone: "green" },
  shift_checkin_confirmed: { icon: "bi-patch-check-fill", tone: "green" },
  shift_checkout: { icon: "bi-box-arrow-right", tone: "blue" },
  shift_checkout_confirmed: { icon: "bi-patch-check-fill", tone: "green" },
  shift_abandoned: { icon: "bi-exclamation-octagon-fill", tone: "red" },
  payout_released: { icon: "bi-cash-coin", tone: "green" },
  dispute_opened: { icon: "bi-shield-exclamation", tone: "red" },
  dispute_resolved: { icon: "bi-hammer", tone: "orange" },
  withdraw_requested: { icon: "bi-bank2", tone: "orange" },
  withdraw_approved: { icon: "bi-check2-all", tone: "green" },
  withdraw_rejected: { icon: "bi-x-octagon-fill", tone: "red" },
  post_moderated: { icon: "bi-shield-lock-fill", tone: "red" },
};

export function getNotificationMeta(eventType) {
  return EVENT_META[eventType] || { icon: "bi-bell-fill", tone: "blue" };
}

export function formatRelativeTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return "Vừa xong";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ngày trước`;
  return dt.toLocaleDateString("vi-VN");
}
