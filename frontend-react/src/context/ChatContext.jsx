import { useCallback, useEffect, useRef, useState } from "react";
import {
  apiFetch,
  getAccessToken,
  parseApiError,
  refreshSession,
} from "../lib/api.js";
import { useAuth } from "./auth-context.js";
import { ChatContext } from "./chat-context.js";

const RECONNECT_DELAYS_MS = [1000, 2000, 5000, 10000, 15000];
const HEARTBEAT_MS = 25000;

function buildChatWsUrl(token) {
  const apiBase = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
  let wsBase;
  if (apiBase) {
    wsBase = apiBase.replace(/^http/i, "ws");
  } else {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    wsBase = `${protocol}//${window.location.host}`;
  }
  return `${wsBase}/ws/chat?token=${encodeURIComponent(token)}`;
}

export function ChatProvider({ children }) {
  const { user } = useAuth();
  const [boxes, setBoxes] = useState([]);
  const [loadingBoxes, setLoadingBoxes] = useState(false);
  const [boxesError, setBoxesError] = useState("");
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadBoxes, setUnreadBoxes] = useState(0);
  const [wsStatus, setWsStatus] = useState("offline");

  const [notifications, setNotifications] = useState([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [notificationsError, setNotificationsError] = useState("");
  const [toasts, setToasts] = useState([]);
  const [adminBadgeCount, setAdminBadgeCount] = useState(0);

  const wsRef = useRef(null);
  const listenersRef = useRef(new Set());
  const retryAttemptRef = useRef(0);
  const toastTimersRef = useRef(new Map());
  const userId = user?.id || null;
  const userRole = user?.role || "user";

  const subscribe = useCallback((listener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const notifySubscribers = useCallback((event) => {
    listenersRef.current.forEach((fn) => {
      try {
        fn(event);
      } catch (err) {
        console.error("Chat subscriber error:", err);
      }
    });
  }, []);

  const refreshUnread = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await apiFetch("/api/chat/unread-count");
      if (!res.ok) return;
      const data = await res.json();
      setUnreadMessages(Number(data?.unread_messages || 0));
      setUnreadBoxes(Number(data?.unread_boxes || 0));
    } catch {
      // Network glitches are surfaced via refreshBoxes or wsStatus
    }
  }, [userId]);

  const refreshBoxes = useCallback(async () => {
    if (!userId) return;
    setLoadingBoxes(true);
    try {
      const res = await apiFetch("/api/chat/boxes");
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không tải được danh sách trò chuyện"));
      }
      const data = await res.json();
      setBoxes(Array.isArray(data) ? data : []);
      setBoxesError("");
    } catch (err) {
      setBoxesError(err.message || "Không tải được danh sách trò chuyện");
    } finally {
      setLoadingBoxes(false);
    }
  }, [userId]);

  const upsertBox = useCallback((nextBox) => {
    if (!nextBox?.id) return;
    setBoxes((prev) => {
      const without = prev.filter((item) => item.id !== nextBox.id);
      return [nextBox, ...without].sort(
        (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      );
    });
  }, []);

  const markBoxReadLocal = useCallback(
    (boxId) => {
      let clearedCount = 0;
      setBoxes((prev) =>
        prev.map((item) => {
          if (item.id !== boxId) return item;
          clearedCount = Number(item.unread_count || 0);
          return {
            ...item,
            unread_count: 0,
            is_read: item.last_sender_id !== userId ? true : item.is_read,
          };
        })
      );
      if (clearedCount > 0) {
        setUnreadMessages((prev) => Math.max(0, prev - clearedCount));
        setUnreadBoxes((prev) => Math.max(0, prev - 1));
      }
      refreshUnread();
    },
    [refreshUnread, userId]
  );

  const refreshAdminBadge = useCallback(async () => {
    if (!userId || userRole !== "admin") return;
    try {
      const res = await apiFetch("/api/admin/overview");
      if (!res.ok) return;
      const data = await res.json();
      setAdminBadgeCount(Number(data?.action_badge_total || 0));
    } catch {
      // Non-critical background badge refresh
    }
  }, [userId, userRole]);

  const refreshNotifications = useCallback(async () => {
    if (!userId) return;
    setLoadingNotifications(true);
    try {
      const res = await apiFetch("/api/notifications?limit=30");
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không tải được thông báo"));
      }
      const data = await res.json();
      setNotifications(Array.isArray(data?.items) ? data.items : []);
      setUnreadNotifications(Number(data?.unread_count || 0));
      setNotificationsError("");
    } catch (err) {
      setNotificationsError(err.message || "Không tải được thông báo");
    } finally {
      setLoadingNotifications(false);
    }
  }, [userId]);

  const dismissToast = useCallback((toastId) => {
    const timer = toastTimersRef.current.get(toastId);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(toastId);
    }
    setToasts((prev) => prev.filter((item) => item.id !== toastId));
  }, []);

  const pushToast = useCallback(
    (notif) => {
      if (!notif?.id) return;
      const toastId = notif.id;
      const prevTimer = toastTimersRef.current.get(toastId);
      if (prevTimer) clearTimeout(prevTimer);

      setToasts((prev) => {
        const filtered = prev.filter((item) => item.id !== toastId);
        return [notif, ...filtered].slice(0, 3);
      });

      const timer = setTimeout(() => {
        toastTimersRef.current.delete(toastId);
        setToasts((prev) => prev.filter((item) => item.id !== toastId));
      }, 5500);
      toastTimersRef.current.set(toastId, timer);
    },
    []
  );

  const markNotificationRead = useCallback(
    async (notificationId) => {
      if (!userId || !notificationId) return false;
      try {
        const res = await apiFetch(`/api/notifications/${notificationId}/read`, {
          method: "POST",
        });
        if (!res.ok) return false;
        const data = await res.json();
        setNotifications((prev) =>
          prev.map((item) =>
            item.id === notificationId ? { ...item, is_read: true } : item
          )
        );
        setUnreadNotifications(Number(data?.unread_count ?? 0));
        return true;
      } catch {
        return false;
      }
    },
    [userId]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!userId) return false;
    try {
      const res = await apiFetch("/api/notifications/read-all", {
        method: "POST",
      });
      if (!res.ok) return false;
      const data = await res.json();
      setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true })));
      setUnreadNotifications(Number(data?.unread_count ?? 0));
      return true;
    } catch {
      return false;
    }
  }, [userId]);

  const sendWsFrame = useCallback((payload) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!userId) {
      return undefined;
    }

    let cancelled = false;
    let reconnectTimer = null;
    let heartbeatTimer = null;

    Promise.resolve().then(() => {
      if (!cancelled) {
        refreshBoxes();
        refreshUnread();
        refreshNotifications();
        refreshAdminBadge();
      }
    });

    const handleAdminQueuesUpdated = () => {
      refreshAdminBadge();
    };
    window.addEventListener("admin-queues-updated", handleAdminQueuesUpdated);

    const cleanupSocket = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (wsRef.current) {
        const oldWs = wsRef.current;
        wsRef.current = null;
        oldWs.onopen = null;
        oldWs.onmessage = null;
        oldWs.onerror = null;
        oldWs.onclose = null;
        if (
          oldWs.readyState === WebSocket.OPEN ||
          oldWs.readyState === WebSocket.CONNECTING
        ) {
          oldWs.close();
        }
      }
    };

    const scheduleReconnect = (delayMs) => {
      if (cancelled) return;
      setWsStatus("reconnecting");
      reconnectTimer = setTimeout(() => {
        connectSocket();
      }, delayMs);
    };

    const connectSocket = async () => {
      if (cancelled) return;
      cleanupSocket();

      let token = getAccessToken();
      if (!token) {
        const refreshed = await refreshSession();
        if (cancelled) return;
        token = refreshed?.access_token || null;
      }
      if (!token) {
        setWsStatus("offline");
        return;
      }

      setWsStatus(retryAttemptRef.current > 0 ? "reconnecting" : "connecting");
      let authErrorHandled = false;
      const ws = new WebSocket(buildChatWsUrl(token));
      wsRef.current = ws;

      const recoverAuthAndReconnect = async () => {
        const refreshed = await refreshSession();
        if (cancelled) return;
        if (!refreshed?.access_token) {
          setWsStatus("offline");
          return;
        }
        retryAttemptRef.current = 0;
        scheduleReconnect(300);
      };

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        const hadRetries = retryAttemptRef.current > 0;
        retryAttemptRef.current = 0;
        setWsStatus("connected");

        if (hadRetries) {
          refreshBoxes();
          refreshUnread();
          refreshNotifications();
          refreshAdminBadge();
          notifySubscribers({ type: "ws_reconnected" });
        }

        heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, HEARTBEAT_MS);
      };

      ws.onmessage = (msgEvent) => {
        let data;
        try {
          data = JSON.parse(msgEvent.data);
        } catch {
          return;
        }
        if (!data || typeof data !== "object") return;

        if (data.type === "auth_error") {
          authErrorHandled = true;
          ws.close();
          recoverAuthAndReconnect();
          return;
        }

        if (data.type === "new_message") {
          if (data.box) {
            upsertBox(data.box);
          }
          refreshUnread();
          notifySubscribers(data);
          return;
        }

        if (data.type === "messages_read") {
          const targetBoxId = data.box_id;
          const isMeReader = data.reader_id === userId;
          setBoxes((prev) =>
            prev.map((item) => {
              if (item.id !== targetBoxId) return item;
              return {
                ...item,
                unread_count: isMeReader ? 0 : item.unread_count,
                is_read: true,
              };
            })
          );
          if (isMeReader) {
            refreshUnread();
          }
          notifySubscribers(data);
          return;
        }

        if (data.type === "presence") {
          setBoxes((prev) =>
            prev.map((item) =>
              item.peer?.id === data.user_id
                ? {
                    ...item,
                    peer: { ...item.peer, is_online: Boolean(data.is_online) },
                  }
                : item
            )
          );
          notifySubscribers(data);
          return;
        }

        if (data.type === "notification" && data.notification) {
          const incoming = data.notification;
          setNotifications((prev) => {
            const without = prev.filter((item) => item.id !== incoming.id);
            return [incoming, ...without].slice(0, 50);
          });
          setUnreadNotifications((prev) =>
            typeof data.unread_count === "number" ? data.unread_count : prev + 1
          );
          pushToast(incoming);

          const evType = incoming.event_type || "";
          if (
            evType.startsWith("job_") ||
            evType.startsWith("shift_") ||
            evType === "standby_promoted"
          ) {
            window.dispatchEvent(new CustomEvent("job-requests-updated"));
          }
          if (
            userRole === "admin" &&
            (evType === "withdraw_requested" || evType === "dispute_opened")
          ) {
            refreshAdminBadge();
          }

          notifySubscribers(data);
        }
      };

      ws.onerror = () => {
        // Closed handler handles exponential backoff cleanly
      };

      ws.onclose = async (closeEvent) => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (cancelled || authErrorHandled) return;

        if (closeEvent.code === 4401) {
          recoverAuthAndReconnect();
          return;
        }

        const idx = Math.min(retryAttemptRef.current, RECONNECT_DELAYS_MS.length - 1);
        const delay = RECONNECT_DELAYS_MS[idx];
        retryAttemptRef.current += 1;
        scheduleReconnect(delay);
      };
    };

    connectSocket();

    const timersMap = toastTimersRef.current;
    return () => {
      cancelled = true;
      window.removeEventListener("admin-queues-updated", handleAdminQueuesUpdated);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      timersMap.forEach((timerId) => clearTimeout(timerId));
      timersMap.clear();
      cleanupSocket();
    };
  }, [
    notifySubscribers,
    pushToast,
    refreshAdminBadge,
    refreshBoxes,
    refreshNotifications,
    refreshUnread,
    upsertBox,
    userId,
    userRole,
  ]);

  const value = {
    boxes: userId ? boxes : [],
    loadingBoxes: userId ? loadingBoxes : false,
    boxesError: userId ? boxesError : "",
    unreadMessages: userId ? unreadMessages : 0,
    unreadBoxes: userId ? unreadBoxes : 0,
    wsStatus: userId ? wsStatus : "offline",
    notifications: userId ? notifications : [],
    unreadNotifications: userId ? unreadNotifications : 0,
    loadingNotifications: userId ? loadingNotifications : false,
    notificationsError: userId ? notificationsError : "",
    toasts: userId ? toasts : [],
    adminBadgeCount: userId && userRole === "admin" ? adminBadgeCount : 0,
    refreshBoxes,
    refreshUnread,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    dismissToast,
    refreshAdminBadge,
    upsertBox,
    markBoxReadLocal,
    sendWsFrame,
    subscribe,
  };

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
