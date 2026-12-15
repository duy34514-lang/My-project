import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useChat } from "../context/chat-context.js";
import {
  formatRelativeTime,
  getNotificationMeta,
} from "../lib/notificationMeta.js";

export default function NotificationBell() {
  const navigate = useNavigate();
  const {
    notifications,
    unreadNotifications,
    loadingNotifications,
    notificationsError,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
  } = useChat();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onEsc = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        refreshNotifications();
      }
      return next;
    });
  };

  const handleItemClick = async (item) => {
    if (!item.is_read) {
      await markNotificationRead(item.id);
    }
    setOpen(false);
    navigate(item.link_url || "/");
  };

  return (
    <div ref={wrapRef} className="notif-wrap">
      <button
        type="button"
        className="icon-btn"
        aria-label="Thông báo"
        aria-expanded={open}
        onClick={handleToggle}
      >
        <i className="bi bi-bell"></i>
        {unreadNotifications > 0 && (
          <span className="notify-count">
            {unreadNotifications > 99 ? "99+" : unreadNotifications}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            className="notif-mobile-backdrop"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            className="notif-dropdown"
            role="dialog"
            aria-label="Danh sách thông báo"
          >
            <span className="notif-sheet-handle" aria-hidden="true" />
            <div className="notif-head">
              <div className="notif-head-title">
                <span>Thông báo</span>
                {unreadNotifications > 0 && (
                  <span className="notif-unread-pill">
                    {unreadNotifications} mới
                  </span>
                )}
              </div>
              <button
                type="button"
                className="notif-mark-all-btn"
                disabled={unreadNotifications === 0}
                onClick={markAllNotificationsRead}
              >
                Đánh dấu tất cả đã đọc
              </button>
            </div>

            <div className="notif-list">
              {loadingNotifications && notifications.length === 0 && (
                <div className="notif-state">Đang tải thông báo...</div>
              )}

              {notificationsError && (
                <div className="notif-state err">
                  <div>{notificationsError}</div>
                  <button
                    type="button"
                    className="notif-retry-btn"
                    onClick={refreshNotifications}
                  >
                    Thử lại
                  </button>
                </div>
              )}

              {!loadingNotifications &&
                !notificationsError &&
                notifications.length === 0 && (
                  <div className="notif-state">
                    Bạn chưa có thông báo nào.
                  </div>
                )}

              {notifications.map((item) => {
                const meta = getNotificationMeta(item.event_type);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`notif-item ${item.is_read ? "" : "unread"}`}
                    onClick={() => handleItemClick(item)}
                  >
                    <span className={`notif-ico ${meta.tone}`}>
                      <i className={`bi ${meta.icon}`}></i>
                    </span>
                    <span className="notif-content">
                      <span className="notif-item-title">{item.title}</span>
                      <div className="notif-item-body">{item.body}</div>
                      <div className="notif-item-time">
                        {formatRelativeTime(item.created_at)}
                      </div>
                    </span>
                    {!item.is_read && <span className="notif-unread-dot" />}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
