import { useNavigate } from "react-router-dom";
import { useChat } from "../context/chat-context.js";
import { getNotificationMeta } from "../lib/notificationMeta.js";

export default function NotificationToasts() {
  const navigate = useNavigate();
  const { toasts, dismissToast, markNotificationRead } = useChat();

  if (!toasts || toasts.length === 0) return null;

  const handleOpenToast = async (toast) => {
    dismissToast(toast.id);
    if (!toast.is_read) {
      await markNotificationRead(toast.id);
    }
    navigate(toast.link_url || "/");
  };

  return (
    <div className="notif-toast-stack" aria-live="polite">
      {toasts.map((toast) => {
        const meta = getNotificationMeta(toast.event_type);
        return (
          <div key={toast.id} className="notif-toast" role="status">
            <span className={`notif-ico ${meta.tone}`}>
              <i className={`bi ${meta.icon}`}></i>
            </span>
            <button
              type="button"
              className="notif-toast-body-btn"
              onClick={() => handleOpenToast(toast)}
            >
              <div className="notif-item-title">{toast.title}</div>
              <div className="notif-item-body">{toast.body}</div>
            </button>
            <button
              type="button"
              className="notif-toast-close"
              aria-label="Đóng thông báo"
              onClick={() => dismissToast(toast.id)}
            >
              <i className="bi bi-x-lg"></i>
            </button>
          </div>
        );
      })}
    </div>
  );
}
