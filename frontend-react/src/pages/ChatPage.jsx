import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import JobRequestModal from "../components/JobRequestModal.jsx";
import { useAuth } from "../context/auth-context.js";
import { useChat } from "../context/chat-context.js";
import { apiFetch, apiUrl, parseApiError } from "../lib/api.js";
import "../styles/chat.css";

const QUICK_EMOJIS = [
  "👍",
  "😊",
  "🙏",
  "🛵",
  "📍",
  "⏰",
  "✅",
  "🔥",
  "💼",
  "📞",
  "❤️",
  "🤝",
];

const MAX_CHAT_IMG_BYTES = 5 * 1024 * 1024;
const MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024;

function parsePositiveInt(raw) {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function formatRelativeTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 60) return "Vừa xong";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return "Hôm qua";
  return dt.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

function formatTimeHm(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

function getDayKey(iso) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`;
}

function formatDateDivider(iso) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = `${yest.getFullYear()}-${yest.getMonth()}-${yest.getDate()}`;
  const targetKey = getDayKey(iso);
  const ddmmyyyy = dt.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  if (targetKey === todayKey) return `Hôm nay, ${ddmmyyyy}`;
  if (targetKey === yestKey) return `Hôm qua, ${ddmmyyyy}`;
  return ddmmyyyy;
}

function formatWageText(post) {
  if (!post) return "";
  const unit = post.wage_unit === "hour" ? "giờ" : "ca";
  const base =
    post.wage_amount != null
      ? `${Number(post.wage_amount).toLocaleString("vi-VN")}đ/${unit}`
      : "Thỏa thuận";
  const bonus =
    Number(post.urgent_bonus || 0) > 0
      ? ` (+${Number(post.urgent_bonus).toLocaleString("vi-VN")}đ thưởng gấp)`
      : "";
  return `${base}${bonus}`;
}

function formatShiftTime(post) {
  if (!post?.start_time) return "Chưa cập nhật giờ làm";
  const start = new Date(post.start_time);
  const startHm = start.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const dateStr = start.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  if (!post.end_time) return `${startHm} • ${dateStr}`;
  const endHm = new Date(post.end_time).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${startHm} - ${endHm} • ${dateStr}`;
}

function formatRoleLabel(peer) {
  if (!peer) return "Thành viên";
  return peer.role === "admin" ? "Quản trị viên" : "Thành viên";
}

function AvatarBadge({ person, size = "" }) {
  const initial = (person?.username || "U").trim().charAt(0).toUpperCase();
  const wrapClass = size ? `chat-avatar-wrap ${size}` : "chat-avatar-wrap";
  return (
    <div className={wrapClass}>
      <div className="chat-avatar-circle">
        {person?.avatar_url ? (
          <img
            src={apiUrl(`/uploads/${person.avatar_url}`)}
            alt={person.username || "Avatar"}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        ) : (
          <span>{initial}</span>
        )}
      </div>
      {person?.is_online && <span className="chat-presence-dot" title="Đang hoạt động" />}
    </div>
  );
}

function ChatPostMiniMap({ lat, lng }) {
  const hostRef = useRef(null);

  useEffect(() => {
    if (!hostRef.current || lat == null || lng == null) return undefined;
    const map = L.map(hostRef.current, {
      center: [lat, lng],
      zoom: 15,
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
    }).addTo(map);
    const icon = L.divIcon({
      className: "",
      html: `<div style="width:16px;height:16px;border-radius:50%;background:#ef4444;border:3px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,.35);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    });
    L.marker([lat, lng], { icon }).addTo(map);
    return () => {
      map.remove();
    };
  }, [lat, lng]);

  return (
    <div className="chat-mini-map-shell">
      <div ref={hostRef} className="chat-mini-map" />
    </div>
  );
}

export default function ChatPage() {
  const navigate = useNavigate();
  const outletCtx = useOutletContext() || {};
  const setHideMobileNav = outletCtx.setHideMobileNav;
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const {
    boxes,
    loadingBoxes,
    boxesError,
    wsStatus,
    upsertBox,
    markBoxReadLocal,
    refreshBoxes,
    subscribe,
  } = useChat();

  const [selectedBoxId, setSelectedBoxId] = useState(null);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(
    () => searchParams.has("userId") || searchParams.has("boxId")
  );
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);
  const [isMobileView, setIsMobileView] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 768 : false
  );
  const [activeTab, setActiveTab] = useState("all");
  const [searchText, setSearchText] = useState("");

  const [activeBoxDetail, setActiveBoxDetail] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [messagesError, setMessagesError] = useState("");

  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [composerError, setComposerError] = useState("");
  const [pageError, setPageError] = useState("");

  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [showEmojiMenu, setShowEmojiMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const [postModalOpen, setPostModalOpen] = useState(false);
  const [callModalOpen, setCallModalOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState("");
  const [requestModalConfig, setRequestModalConfig] = useState(null);

  const imageInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const draftInputRef = useRef(null);
  const messagesScrollRef = useRef(null);

  const scrollToBottom = useCallback((smooth = false) => {
    requestAnimationFrame(() => {
      const el = messagesScrollRef.current;
      if (!el) return;
      el.scrollTo({
        top: el.scrollHeight,
        behavior: smooth ? "smooth" : "auto",
      });
    });
  }, []);

  const markReadOnServer = useCallback(
    async (boxId) => {
      if (!boxId) return;
      markBoxReadLocal(boxId);
      try {
        await apiFetch(`/api/chat/boxes/${boxId}/read`, { method: "POST" });
      } catch {
        // Non-critical if transient network error; user can retry or WS will sync
      }
    },
    [markBoxReadLocal]
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const handleChange = () => setIsMobileView(mq.matches);
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    setHideMobileNav?.(Boolean(mobileThreadOpen && isMobileView));
    return () => setHideMobileNav?.(false);
  }, [isMobileView, mobileThreadOpen, setHideMobileNav]);

  // Handle deep links: /chat?userId=...&postId=... or /chat?boxId=...
  useEffect(() => {
    const rawUserId = searchParams.get("userId");
    const rawBoxId = searchParams.get("boxId");
    const rawPostId = searchParams.get("postId");

    if (!rawUserId && !rawBoxId) return undefined;

    let cancelled = false;
    (async () => {
      if (rawUserId !== null) {
        const peerId = parsePositiveInt(rawUserId);
        const postId = rawPostId !== null ? parsePositiveInt(rawPostId) : null;
        if (!peerId) {
          setPageError("Mã người dùng không hợp lệ.");
          setSearchParams({}, { replace: true });
          return;
        }
        if (peerId === user?.id) {
          setPageError("Không thể mở trò chuyện với chính mình.");
          setSearchParams({}, { replace: true });
          return;
        }
        if (rawPostId !== null && !postId) {
          setPageError("Mã bài đăng gắn kèm không hợp lệ.");
        }
        try {
          const res = await apiFetch("/api/chat/boxes", {
            method: "POST",
            body: JSON.stringify({
              peer_user_id: peerId,
              post_id: postId,
            }),
          });
          if (!res.ok) {
            throw new Error(await parseApiError(res, "Không thể mở cuộc trò chuyện"));
          }
          const createdBox = await res.json();
          if (cancelled) return;
          upsertBox(createdBox);
          setSelectedBoxId(createdBox.id);
          setMobileThreadOpen(true);
          setActiveBoxDetail(createdBox);
          setPageError("");
        } catch (err) {
          if (!cancelled) {
            setPageError(err.message || "Không thể mở cuộc trò chuyện");
          }
        } finally {
          if (!cancelled) setSearchParams({}, { replace: true });
        }
        return;
      }

      if (rawBoxId !== null) {
        await Promise.resolve();
        const parsedBoxId = parsePositiveInt(rawBoxId);
        if (!parsedBoxId) {
          setPageError("Mã cuộc trò chuyện không hợp lệ.");
        } else {
          setSelectedBoxId(parsedBoxId);
          setMobileThreadOpen(true);
        }
        setSearchParams({}, { replace: true });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [searchParams, setSearchParams, upsertBox, user?.id]);

  const hasQueryTarget = searchParams.has("userId") || searchParams.has("boxId");
  const effectiveBoxId =
    selectedBoxId ?? (!hasQueryTarget && boxes.length > 0 ? boxes[0].id : null);

  const loadBoxMessages = useCallback(
    async (boxId, { scrollBottom = true } = {}) => {
      if (!boxId) return;
      setLoadingMessages(true);
      setMessagesError("");
      try {
        const res = await apiFetch(`/api/chat/boxes/${boxId}/messages?limit=50`);
        if (!res.ok) {
          throw new Error(await parseApiError(res, "Không tải được tin nhắn"));
        }
        const data = await res.json();
        setActiveBoxDetail(data.box);
        upsertBox(data.box);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setHasMore(Boolean(data.has_more));
        if (scrollBottom) scrollToBottom(false);
        if (data.box?.unread_count > 0) {
          markReadOnServer(boxId);
        }
      } catch (err) {
        setMessagesError(err.message || "Không tải được tin nhắn");
      } finally {
        setLoadingMessages(false);
      }
    },
    [markReadOnServer, scrollToBottom, upsertBox]
  );

  useEffect(() => {
    if (!effectiveBoxId) return undefined;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setComposerError("");
      setShowMoreMenu(false);
      setShowPlusMenu(false);
      setShowEmojiMenu(false);
      loadBoxMessages(effectiveBoxId, { scrollBottom: true });
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveBoxId, loadBoxMessages]);

  // Listen to realtime WebSocket events from ChatContext
  useEffect(() => {
    return subscribe((event) => {
      if (event.type === "new_message" && event.box_id === effectiveBoxId) {
        if (event.box) {
          setActiveBoxDetail(event.box);
        }
        if (event.message) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === event.message.id)) return prev;
            return [...prev, event.message];
          });
          scrollToBottom(true);
          if (
            event.message.sender_id !== user?.id &&
            document.visibilityState === "visible"
          ) {
            markReadOnServer(effectiveBoxId);
          }
        }
        return;
      }

      if (event.type === "messages_read" && event.box_id === effectiveBoxId) {
        setMessages((prev) =>
          prev.map((m) => {
            if (event.reader_id === user?.id) {
              return m.sender_id !== user?.id ? { ...m, is_read: true } : m;
            }
            return m.sender_id === user?.id ? { ...m, is_read: true } : m;
          })
        );
        return;
      }

      if (event.type === "presence") {
        setActiveBoxDetail((prev) =>
          prev && prev.peer?.id === event.user_id
            ? { ...prev, peer: { ...prev.peer, is_online: Boolean(event.is_online) } }
            : prev
        );
        return;
      }

      if (event.type === "ws_reconnected" && effectiveBoxId) {
        loadBoxMessages(effectiveBoxId, { scrollBottom: false });
      }
    });
  }, [
    effectiveBoxId,
    loadBoxMessages,
    markReadOnServer,
    scrollToBottom,
    subscribe,
    user?.id,
  ]);

  // Close menus on Escape
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setShowPlusMenu(false);
        setShowEmojiMenu(false);
        setShowMoreMenu(false);
        setLightboxUrl("");
        setPostModalOpen(false);
        setCallModalOpen(false);
        setSupportModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleLoadOlder = async () => {
    if (!effectiveBoxId || !hasMore || loadingMore || messages.length === 0) return;
    const oldestId = messages[0].id;
    const container = messagesScrollRef.current;
    const prevScrollHeight = container ? container.scrollHeight : 0;

    setLoadingMore(true);
    try {
      const res = await apiFetch(
        `/api/chat/boxes/${effectiveBoxId}/messages?before_id=${oldestId}&limit=50`
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Không tải thêm được tin nhắn cũ"));
      }
      const data = await res.json();
      const older = Array.isArray(data.messages) ? data.messages : [];
      setMessages((prev) => {
        const existing = new Set(prev.map((m) => m.id));
        const uniqueOlder = older.filter((m) => !existing.has(m.id));
        return [...uniqueOlder, ...prev];
      });
      setHasMore(Boolean(data.has_more));
      requestAnimationFrame(() => {
        if (container) {
          container.scrollTop = container.scrollHeight - prevScrollHeight;
        }
      });
    } catch (err) {
      setMessagesError(err.message || "Không tải thêm được tin nhắn cũ");
    } finally {
      setLoadingMore(false);
    }
  };

  const dispatchMessage = async (payload, { restoreText = null } = {}) => {
    if (!effectiveBoxId) return false;
    setSending(true);
    setComposerError("");
    try {
      const res = await apiFetch(`/api/chat/boxes/${effectiveBoxId}/messages`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Gửi tin nhắn thất bại"));
      }
      const created = await res.json();
      setMessages((prev) => {
        if (prev.some((m) => m.id === created.id)) return prev;
        return [...prev, created];
      });
      refreshBoxes();
      scrollToBottom(true);
      return true;
    } catch (err) {
      if (restoreText !== null) {
        setDraftText(restoreText);
      }
      setComposerError(err.message || "Gửi tin nhắn thất bại");
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleSendText = async (e) => {
    e?.preventDefault();
    if (sending || uploading || !effectiveBoxId) return;
    const text = draftText.trim();
    if (!text) return;
    if (text.length > 2000) {
      setComposerError("Tin nhắn tối đa 2000 ký tự.");
      return;
    }
    setDraftText("");
    setShowEmojiMenu(false);
    await dispatchMessage({ message_type: "text", content: text }, { restoreText: text });
  };

  const handleAttachmentPick = async (e, expectedKind) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !effectiveBoxId) return;

    const maxBytes = expectedKind === "image" ? MAX_CHAT_IMG_BYTES : MAX_CHAT_FILE_BYTES;
    if (file.size > maxBytes) {
      setComposerError(
        expectedKind === "image"
          ? "Ảnh gửi chat tối đa 5 MB."
          : "Tệp đính kèm tối đa 10 MB."
      );
      return;
    }

    setUploading(true);
    setComposerError("");
    setShowPlusMenu(false);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploadRes = await apiFetch("/api/uploads/chat-attachment", {
        method: "POST",
        body: formData,
      });
      if (!uploadRes.ok) {
        throw new Error(await parseApiError(uploadRes, "Tải tệp lên thất bại"));
      }
      const { item } = await uploadRes.json();
      const messageType = item?.media_type === "image" ? "image" : "file";
      await dispatchMessage({
        message_type: messageType,
        content: "",
        attachment_url: item.path,
        attachment_name: item.original_name || file.name,
      });
    } catch (err) {
      setComposerError(err.message || "Không thể gửi tệp đính kèm");
    } finally {
      setUploading(false);
    }
  };

  const handleSendCurrentLocation = () => {
    if (!effectiveBoxId || sending || uploading) return;
    setShowPlusMenu(false);
    if (!navigator.geolocation) {
      setComposerError("Trình duyệt không hỗ trợ định vị GPS.");
      return;
    }
    setSending(true);
    setComposerError("");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        await dispatchMessage({
          message_type: "location",
          content: "Vị trí hiện tại của tôi",
          lat,
          lng,
        });
      },
      (geoErr) => {
        setSending(false);
        if (geoErr.code === 1) {
          setComposerError("Bạn đã từ chối quyền truy cập GPS.");
        } else if (geoErr.code === 3) {
          setComposerError("Hết thời gian lấy tọa độ GPS, vui lòng thử lại.");
        } else {
          setComposerError("Không thể xác định vị trí GPS hiện tại.");
        }
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleQuickReply = async (text) => {
    if (!effectiveBoxId || sending || uploading) return;
    await dispatchMessage({ message_type: "text", content: text });
  };

  const unreadBoxCount = useMemo(
    () => boxes.filter((b) => Number(b.unread_count || 0) > 0).length,
    [boxes]
  );

  const visibleBoxes = useMemo(() => {
    let list = boxes;
    if (activeTab === "unread") {
      list = list.filter((b) => Number(b.unread_count || 0) > 0);
    } else if (activeTab === "jobs") {
      list = list.filter((b) => Boolean(b.active_post));
    }
    const q = searchText.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (b) =>
        (b.peer?.username || "").toLowerCase().includes(q) ||
        (b.last_message || "").toLowerCase().includes(q) ||
        (b.active_post?.title || "").toLowerCase().includes(q)
    );
  }, [activeTab, boxes, searchText]);

  const currentBox =
    activeBoxDetail && activeBoxDetail.id === effectiveBoxId
      ? activeBoxDetail
      : boxes.find((b) => b.id === effectiveBoxId) || null;
  const peer = currentBox?.peer || null;
  const activePost = currentBox?.active_post || null;

  const lastOwnMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].sender_id === user?.id) return messages[i].id;
    }
    return null;
  }, [messages, user?.id]);

  const handleOpenJobRequestModal = () => {
    if (!peer) return;
    if (
      activePost &&
      activePost.post_type === "hiring" &&
      activePost.user_id !== user?.id
    ) {
      setRequestModalConfig({
        mode: "apply",
        post: {
          ...activePost,
          author: { username: peer.username },
        },
        targetWorker: null,
      });
      return;
    }
    setRequestModalConfig({
      mode: "invite",
      post: null,
      targetWorker: { id: peer.id, username: peer.username },
    });
  };

  const handleDirections = () => {
    if (!activePost) {
      setComposerError("Cuộc trò chuyện chưa gắn bài đăng công việc.");
      return;
    }
    if (activePost.lat != null && activePost.lng != null) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${activePost.lat},${activePost.lng}`,
        "_blank",
        "noopener,noreferrer"
      );
      return;
    }
    if (activePost.work_address) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(activePost.work_address)}`,
        "_blank",
        "noopener,noreferrer"
      );
      return;
    }
    setComposerError("Bài đăng chưa cập nhật địa chỉ hoặc tọa độ GPS.");
  };

  const handleReportOrSupport = () => {
    if (activePost?.job_history_id) {
      const st = activePost.job_history_status;
      if (st === "completed" || st === "disputed" || st === "abandoned") {
        navigate("/history");
      } else {
        navigate("/applied");
      }
      return;
    }
    setSupportModalOpen(true);
  };

  const wsPillLabel =
    wsStatus === "connected"
      ? "Trực tuyến"
      : wsStatus === "reconnecting" || wsStatus === "connecting"
        ? "Đang kết nối"
        : "Ngoại tuyến";

  return (
    <>
      {pageError && (
        <div className="chat-inline-error" role="alert" style={{ margin: "0 0 10px" }}>
          <span>
            <i className="bi bi-exclamation-triangle-fill"></i> {pageError}
          </span>
          <button type="button" onClick={() => setPageError("")}>
            Đóng
          </button>
        </div>
      )}

      <div className={`chat-page ${mobileThreadOpen ? "mobile-thread-open" : ""}`}>
        {/* CỘT TRÁI: DANH SÁCH TRÒ CHUYỆN */}
        <aside className="chat-sidebar">
          <div className="chat-sidebar-head">
            <div className="chat-title-row">
              <h2>Trò chuyện</h2>
              <span className={`chat-ws-pill ${wsStatus}`}>
                <span className="chat-ws-dot"></span>
                {wsPillLabel}
              </span>
            </div>

            <div className="chat-tabs" role="tablist">
              <button
                type="button"
                className={`chat-tab-btn ${activeTab === "all" ? "active" : ""}`}
                onClick={() => setActiveTab("all")}
              >
                Tất cả ({boxes.length})
              </button>
              <button
                type="button"
                className={`chat-tab-btn ${activeTab === "unread" ? "active" : ""}`}
                onClick={() => setActiveTab("unread")}
              >
                Chưa đọc ({unreadBoxCount})
              </button>
              <button
                type="button"
                className={`chat-tab-btn ${activeTab === "jobs" ? "active" : ""}`}
                onClick={() => setActiveTab("jobs")}
              >
                Công việc
              </button>
            </div>
          </div>

          <div className="chat-search-wrap">
            <div className="chat-search-input-box">
              <i className="bi bi-search"></i>
              <input
                type="search"
                placeholder="Tìm kiếm người dùng, tin nhắn..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
          </div>

          <div className="chat-box-list">
            {boxesError && (
              <div className="chat-inline-error">
                <span>{boxesError}</span>
                <button type="button" onClick={refreshBoxes}>
                  Thử lại
                </button>
              </div>
            )}

            {loadingBoxes && boxes.length === 0 && (
              <p className="chat-box-empty">Đang tải danh sách trò chuyện...</p>
            )}

            {!loadingBoxes && visibleBoxes.length === 0 && (
              <p className="chat-box-empty">
                {searchText.trim() || activeTab !== "all"
                  ? "Không tìm thấy cuộc trò chuyện phù hợp."
                  : "Chưa có cuộc trò chuyện nào. Hãy bấm 'Trò chuyện' trên bài đăng hoặc hồ sơ để bắt đầu."}
              </p>
            )}

            {visibleBoxes.map((box) => {
              const isSelected = box.id === effectiveBoxId;
              const isUnread = Number(box.unread_count || 0) > 0;
              return (
                <button
                  key={box.id}
                  type="button"
                  className={`chat-box-item ${isSelected ? "active" : ""}`}
                  onClick={() => {
                    setSelectedBoxId(box.id);
                    setMobileThreadOpen(true);
                  }}
                >
                  <AvatarBadge person={box.peer} />
                  <div className="chat-box-body">
                    <div className="chat-box-top">
                      <span className="chat-box-name">{box.peer?.username}</span>
                      <span className="chat-box-time">
                        {formatRelativeTime(box.updated_at)}
                      </span>
                    </div>
                    <div className="chat-box-sub">
                      {box.peer?.avg_rating != null && (
                        <>
                          <i className="bi bi-star-fill"></i>
                          <span>{box.peer.avg_rating}</span>
                          <span>•</span>
                        </>
                      )}
                      <span>{formatRoleLabel(box.peer)}</span>
                    </div>
                    <div className="chat-box-preview-row">
                      <span className={`chat-box-preview ${isUnread ? "unread" : ""}`}>
                        {box.last_sender_id === user?.id ? "Bạn: " : ""}
                        {box.last_message || "Bắt đầu trao đổi công việc"}
                      </span>
                      {isUnread && (
                        <span className="chat-unread-badge">{box.unread_count}</span>
                      )}
                    </div>
                    {box.active_post && (
                      <span className="chat-post-tag" title={box.active_post.title}>
                        <i className="bi bi-briefcase-fill"></i>
                        <span>{box.active_post.title}</span>
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* CỘT GIỮA: KHUNG NHẮN TIN */}
        <section className="chat-thread-col">
          {!currentBox ? (
            <div className="chat-thread-empty">
              <i className="bi bi-chat-dots"></i>
              <h3>Chọn một cuộc trò chuyện</h3>
              <p>
                Tin nhắn thời gian thực giúp bạn trao đổi ca làm, gửi vị trí GPS và xác
                nhận công việc nhanh chóng.
              </p>
            </div>
          ) : (
            <>
              <header className="chat-thread-header">
                <button
                  type="button"
                  className="chat-mobile-back-btn"
                  aria-label="Quay lại danh sách trò chuyện"
                  onClick={() => setMobileThreadOpen(false)}
                >
                  <i className="bi bi-arrow-left"></i>
                </button>
                <button
                  type="button"
                  className="chat-peer-link"
                  onClick={() => navigate(`/users/${peer.id}`)}
                >
                  <AvatarBadge person={peer} />
                  <div>
                    <div className="chat-peer-title">
                      <span className="chat-peer-name">{peer.username}</span>
                      <span className="chat-peer-rating">
                        <i className="bi bi-star-fill"></i>
                        {peer.avg_rating != null ? peer.avg_rating : "Mới"} ({peer.trust_score}% Uy tín)
                      </span>
                    </div>
                    <div className="chat-peer-sub">
                      {formatRoleLabel(peer)} •{" "}
                      {peer.is_online ? (
                        <span className="online-txt">Đang hoạt động</span>
                      ) : (
                        <span>Ngoại tuyến</span>
                      )}
                    </div>
                  </div>
                </button>

                <div className="chat-header-actions">
                  <button
                    type="button"
                    className="chat-hdr-btn"
                    onClick={() => setCallModalOpen(true)}
                  >
                    <i className="bi bi-telephone"></i>
                    <span>Gọi điện</span>
                  </button>
                  <button
                    type="button"
                    className="chat-hdr-btn accent"
                    onClick={handleOpenJobRequestModal}
                  >
                    <i className="bi bi-send-check"></i>
                    <span>Mời / Nhận việc</span>
                  </button>
                  <button
                    type="button"
                    className="chat-hdr-btn chat-desktop-more-btn"
                    onClick={() => setShowMoreMenu((prev) => !prev)}
                  >
                    <i className="bi bi-info-circle"></i>
                    <span>Thêm</span>
                  </button>
                  <button
                    type="button"
                    className="chat-mobile-info-btn"
                    aria-label="Thông tin công việc"
                    onClick={() => setMobileInfoOpen(true)}
                  >
                    <i className="bi bi-info-circle"></i>
                  </button>

                  {showMoreMenu && (
                    <div className="chat-more-menu">
                      <button
                        type="button"
                        onClick={() => {
                          setShowMoreMenu(false);
                          navigate(`/users/${peer.id}`);
                        }}
                      >
                        <i className="bi bi-person-badge"></i> Xem hồ sơ thành viên
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMoreMenu(false);
                          loadBoxMessages(currentBox.id, { scrollBottom: false });
                        }}
                      >
                        <i className="bi bi-arrow-clockwise"></i> Tải lại tin nhắn
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMoreMenu(false);
                          markReadOnServer(currentBox.id);
                        }}
                      >
                        <i className="bi bi-check2-all"></i> Đánh dấu đã đọc
                      </button>
                    </div>
                  )}
                </div>
              </header>

              {activePost && (
                <div className="chat-pinned-banner">
                  <div className="chat-pinned-info">
                    <div className="chat-pinned-title">
                      <i className="bi bi-briefcase-fill"></i>
                      <span>Trao đổi về: {activePost.title}</span>
                    </div>
                    <div className="chat-pinned-meta">
                      {formatWageText(activePost)}
                      {activePost.is_guaranteed ? " • Đã bảo lãnh" : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="chat-banner-btn"
                    onClick={() => setPostModalOpen(true)}
                  >
                    Xem bài đăng
                  </button>
                </div>
              )}

              <div ref={messagesScrollRef} className="chat-messages-scroll">
                {hasMore && (
                  <button
                    type="button"
                    className="chat-load-more-btn"
                    disabled={loadingMore}
                    onClick={handleLoadOlder}
                  >
                    {loadingMore ? "Đang tải..." : "Xem tin nhắn cũ hơn"}
                  </button>
                )}

                {loadingMessages && (
                  <p className="chat-box-empty">Đang tải lịch sử tin nhắn...</p>
                )}

                {messagesError && (
                  <div className="chat-inline-error">
                    <span>{messagesError}</span>
                    <button
                      type="button"
                      onClick={() =>
                        loadBoxMessages(currentBox.id, { scrollBottom: true })
                      }
                    >
                      Thử lại
                    </button>
                  </div>
                )}

                {!loadingMessages && messages.length === 0 && !messagesError && (
                  <p className="chat-box-empty">
                    Chưa có tin nhắn nào. Hãy gửi lời chào hoặc câu hỏi về công việc cho{" "}
                    <strong>{peer.username}</strong>.
                  </p>
                )}

                {messages.map((msg, idx) => {
                  const isMine = msg.sender_id === user?.id;
                  const prevMsg = idx > 0 ? messages[idx - 1] : null;
                  const showDivider =
                    !prevMsg ||
                    getDayKey(prevMsg.created_at) !== getDayKey(msg.created_at);
                  const isLastOwn = isMine && msg.id === lastOwnMessageId;

                  return (
                    <div key={msg.id} style={{ display: "contents" }}>
                      {showDivider && (
                        <div className="chat-date-divider">
                          {formatDateDivider(msg.created_at)}
                        </div>
                      )}

                      <div className={`chat-msg-row ${isMine ? "mine" : "theirs"}`}>
                        {!isMine && <AvatarBadge person={peer} size="sm" />}

                        <div className="chat-msg-stack">
                          <div className="chat-msg-bubble-line">
                            <div className="chat-bubble">
                              {msg.message_type === "image" && msg.attachment_url && (
                                <img
                                  className="chat-msg-image"
                                  src={apiUrl(`/uploads/${msg.attachment_url}`)}
                                  alt={msg.attachment_name || "Ảnh đính kèm"}
                                  onClick={() =>
                                    setLightboxUrl(
                                      apiUrl(`/uploads/${msg.attachment_url}`)
                                    )
                                  }
                                />
                              )}

                              {msg.message_type === "file" && msg.attachment_url && (
                                <a
                                  className="chat-file-card"
                                  href={apiUrl(`/uploads/${msg.attachment_url}`)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <i className="bi bi-file-earmark-arrow-down-fill"></i>
                                  <div className="chat-file-meta">
                                    <span className="chat-file-name">
                                      {msg.attachment_name || "Tài liệu đính kèm"}
                                    </span>
                                    <span className="chat-file-action">
                                      Bấm để mở / tải xuống
                                    </span>
                                  </div>
                                </a>
                              )}

                              {msg.message_type === "location" &&
                                msg.lat != null &&
                                msg.lng != null && (
                                  <div className="chat-loc-card">
                                    <span className="chat-loc-title">
                                      <i className="bi bi-geo-alt-fill"></i> Vị trí đã
                                      chia sẻ
                                    </span>
                                    <span className="chat-loc-coords">
                                      Lat {msg.lat} • Lng {msg.lng}
                                    </span>
                                    <a
                                      className="chat-loc-link"
                                      href={`https://www.openstreetmap.org/?mlat=${msg.lat}&mlon=${msg.lng}#map=16/${msg.lat}/${msg.lng}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                    >
                                      <i className="bi bi-map"></i> Mở trên bản đồ
                                    </a>
                                  </div>
                                )}

                              {msg.content && <span>{msg.content}</span>}
                            </div>

                            <span className="chat-msg-time-inline">
                              {formatTimeHm(msg.created_at)}
                            </span>
                          </div>

                          {isLastOwn && (
                            <span className="chat-msg-receipt">
                              {msg.is_read ? "Đã xem" : "Đã gửi"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="chat-quick-replies">
                <button
                  type="button"
                  className="chat-quick-chip"
                  disabled={sending || uploading}
                  onClick={handleSendCurrentLocation}
                >
                  <i className="bi bi-geo-alt-fill" style={{ color: "#ef4444" }}></i> Gửi
                  vị trí hiện tại
                </button>
                <button
                  type="button"
                  className="chat-quick-chip"
                  disabled={sending || uploading}
                  onClick={() => handleQuickReply("Dạ vâng anh, em nắm thông tin rồi ạ!")}
                >
                  👍 Dạ vâng anh
                </button>
                <button
                  type="button"
                  className="chat-quick-chip"
                  disabled={sending || uploading}
                  onClick={() => handleQuickReply("Em đang trên đường tới địa điểm làm ạ!")}
                >
                  🛵 Em đang trên đường tới
                </button>
                <button
                  type="button"
                  className="chat-quick-chip"
                  disabled={sending || uploading}
                  onClick={() =>
                    handleQuickReply("Anh/chị cho em xin số điện thoại liên hệ ca làm với ạ.")
                  }
                >
                  📞 Xin số điện thoại
                </button>
              </div>

              {composerError && (
                <div className="chat-inline-error" role="alert">
                  <span>{composerError}</span>
                  <button type="button" onClick={() => setComposerError("")}>
                    ×
                  </button>
                </div>
              )}

              <form className="chat-composer" onSubmit={handleSendText}>
                <input
                  ref={imageInputRef}
                  type="file"
                  className="chat-hidden-input"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => handleAttachmentPick(e, "image")}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  className="chat-hidden-input"
                  accept=".pdf,.txt,.docx,.xlsx"
                  onChange={(e) => handleAttachmentPick(e, "file")}
                />

                {showPlusMenu && (
                  <div className="chat-popover left">
                    <button
                      type="button"
                      onClick={() => {
                        setShowPlusMenu(false);
                        imageInputRef.current?.click();
                      }}
                    >
                      <i className="bi bi-image"></i> Gửi ảnh (.jpg, .png, .webp)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPlusMenu(false);
                        fileInputRef.current?.click();
                      }}
                    >
                      <i className="bi bi-paperclip"></i> Gửi tài liệu (.pdf, .docx...)
                    </button>
                    <button type="button" onClick={handleSendCurrentLocation}>
                      <i className="bi bi-geo-alt"></i> Chia sẻ vị trí GPS
                    </button>
                  </div>
                )}

                {showEmojiMenu && (
                  <div className="chat-popover emoji">
                    {QUICK_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          setDraftText((prev) => `${prev}${em}`);
                          setShowEmojiMenu(false);
                          draftInputRef.current?.focus();
                        }}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  className="chat-tool-btn"
                  aria-label="Thêm tùy chọn"
                  disabled={uploading || sending}
                  onClick={() => {
                    setShowPlusMenu((p) => !p);
                    setShowEmojiMenu(false);
                  }}
                >
                  <i className="bi bi-plus-circle"></i>{" "}
                  <span className="chat-tool-label">Thêm</span>
                </button>

                <button
                  type="button"
                  className="chat-tool-btn"
                  aria-label="Gửi ảnh"
                  title="Gửi ảnh"
                  disabled={uploading || sending}
                  onClick={() => imageInputRef.current?.click()}
                >
                  <i className="bi bi-camera"></i>
                </button>

                <button
                  type="button"
                  className="chat-tool-btn"
                  aria-label="Gửi tệp"
                  disabled={uploading || sending}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <i className="bi bi-paperclip"></i>{" "}
                  <span className="chat-tool-label">File</span>
                </button>

                <button
                  type="button"
                  className="chat-tool-btn"
                  aria-label="Gửi vị trí GPS"
                  title="Gửi vị trí GPS"
                  disabled={uploading || sending}
                  onClick={handleSendCurrentLocation}
                >
                  <i className="bi bi-geo-alt"></i>
                </button>

                <div className="chat-input-pill">
                  <input
                    ref={draftInputRef}
                    type="text"
                    placeholder={
                      uploading
                        ? "Đang tải tệp lên..."
                        : "Nhập tin nhắn... (Nhấn Enter để gửi)"
                    }
                    value={draftText}
                    disabled={uploading}
                    onChange={(e) => setDraftText(e.target.value)}
                  />
                  <button
                    type="button"
                    className="chat-emoji-trigger"
                    aria-label="Chọn biểu tượng cảm xúc"
                    onClick={() => {
                      setShowEmojiMenu((p) => !p);
                      setShowPlusMenu(false);
                    }}
                  >
                    <i className="bi bi-emoji-smile"></i>
                  </button>
                </div>

                <button
                  type="submit"
                  className="chat-send-btn"
                  disabled={sending || uploading || !draftText.trim()}
                >
                  <i className="bi bi-send-fill"></i>
                  <span>{sending ? "Đang gửi" : "Gửi"}</span>
                </button>
              </form>
            </>
          )}
        </section>

        {/* CỘT PHẢI: THÔNG TIN CÔNG VIỆC */}
        <aside className="chat-info-col">
          <h3 className="chat-info-heading">Thông tin công việc</h3>

          {!currentBox ? (
            <div className="chat-info-card">
              <p className="chat-box-sub">
                Chọn cuộc trò chuyện để xem hồ sơ đối tác và ca làm liên kết.
              </p>
            </div>
          ) : (
            <>
              <div className="chat-info-card">
                <div className="chat-info-peer">
                  <AvatarBadge person={peer} size="lg" />
                  <div style={{ minWidth: 0 }}>
                    <div className="chat-info-peer-name">{peer.username}</div>
                    <div className="chat-info-peer-meta">
                      {formatRoleLabel(peer)} • {peer.trust_score}% Uy tín
                    </div>
                  </div>
                </div>
              </div>

              {activePost ? (
                <div className="chat-info-card">
                  <div className="chat-info-job-title">{activePost.title}</div>
                  <span
                    className={`chat-status-pill ${
                      activePost.status === "closed" ? "closed" : ""
                    }`}
                  >
                    {activePost.job_history_status === "working"
                      ? "Đang làm việc (working)"
                      : activePost.job_history_status === "completed"
                        ? "Đã hoàn thành"
                        : activePost.job_request_status === "accepted" ||
                            activePost.job_request_status === "moving"
                          ? "Đã nhận ca"
                          : activePost.status === "open"
                            ? "Đang tuyển / mở"
                            : "Đã đóng"}
                  </span>

                  <div className="chat-info-row">
                    <i className="bi bi-clock"></i>
                    <span>{formatShiftTime(activePost)}</span>
                  </div>

                  <div className="chat-info-row">
                    <i className="bi bi-cash-coin"></i>
                    <span>{formatWageText(activePost)}</span>
                  </div>

                  <div className="chat-info-row">
                    <i className="bi bi-geo-alt"></i>
                    <span>
                      {activePost.work_address || "Chưa cập nhật địa chỉ cụ thể"}
                    </span>
                  </div>

                  {activePost.lat != null && activePost.lng != null && (
                    <ChatPostMiniMap lat={activePost.lat} lng={activePost.lng} />
                  )}
                </div>
              ) : (
                <div className="chat-info-card">
                  <p className="chat-box-sub">
                    Cuộc trò chuyện này chưa gắn bài đăng công việc cụ thể.
                  </p>
                </div>
              )}

              <div className="chat-side-actions">
                {activePost && (
                  <button
                    type="button"
                    className="chat-side-btn"
                    onClick={() => setPostModalOpen(true)}
                  >
                    <i className="bi bi-file-earmark-text"></i> Xem bài đăng gốc
                  </button>
                )}

                <button
                  type="button"
                  className="chat-side-btn"
                  onClick={handleDirections}
                >
                  <i className="bi bi-geo-alt"></i> Chỉ đường đến quán
                </button>

                <button
                  type="button"
                  className="chat-side-btn danger"
                  onClick={handleReportOrSupport}
                >
                  <i className="bi bi-exclamation-triangle-fill"></i> Báo cáo / Hỗ trợ
                </button>
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Modal xem chi tiết bài đăng gốc */}
      {postModalOpen && activePost && (
        <div
          className="chat-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPostModalOpen(false);
          }}
        >
          <div className="chat-modal-card">
            <div className="chat-modal-head">
              <h3>Chi tiết bài đăng</h3>
              <button
                type="button"
                className="chat-modal-close"
                onClick={() => setPostModalOpen(false)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <h4 style={{ fontSize: "15px", color: "#0f172a" }}>{activePost.title}</h4>
            <div className="chat-info-row">
              <i className="bi bi-clock"></i>
              <span>{formatShiftTime(activePost)}</span>
            </div>
            <div className="chat-info-row">
              <i className="bi bi-cash-coin"></i>
              <span>{formatWageText(activePost)}</span>
            </div>
            <div className="chat-info-row">
              <i className="bi bi-geo-alt"></i>
              <span>{activePost.work_address || "Chưa cập nhật địa chỉ"}</span>
            </div>
            <div className="chat-info-row">
              <i className="bi bi-people"></i>
              <span>
                Tuyển {activePost.max_workers} chính thức • {activePost.backup_slots} dự
                phòng
              </span>
            </div>
            {activePost.content && (
              <p
                style={{
                  fontSize: "13.5px",
                  lineHeight: 1.5,
                  color: "#334155",
                  whiteSpace: "pre-wrap",
                  background: "#f8fafc",
                  padding: "10px 12px",
                  borderRadius: "10px",
                }}
              >
                {activePost.content}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Modal Gọi điện bảo mật */}
      {callModalOpen && peer && (
        <div
          className="chat-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCallModalOpen(false);
          }}
        >
          <div className="chat-modal-card">
            <div className="chat-modal-head">
              <h3>Liên hệ điện thoại</h3>
              <button
                type="button"
                className="chat-modal-close"
                onClick={() => setCallModalOpen(false)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            {peer.can_call && peer.phone_number ? (
              <>
                <p style={{ fontSize: "13.5px", color: "#334155", lineHeight: 1.5 }}>
                  Số điện thoại của <strong>{peer.username}</strong>:
                </p>
                <a
                  href={`tel:${peer.phone_number}`}
                  className="chat-send-btn"
                  style={{ textDecoration: "none", justifyContent: "center" }}
                >
                  <i className="bi bi-telephone-fill"></i> Gọi {peer.phone_number}
                </a>
              </>
            ) : (
              <p style={{ fontSize: "13.5px", color: "#475569", lineHeight: 1.55 }}>
                Vì lý do bảo mật, số điện thoại chỉ được hiển thị sau khi hai bên đã có
                đơn ứng tuyển / lời mời được chấp nhận (hoặc đối tác chưa cập nhật số điện
                thoại trong hồ sơ).
              </p>
            )}
          </div>
        </div>
      )}

      {/* Modal Hỗ trợ khi chưa có ca làm */}
      {supportModalOpen && (
        <div
          className="chat-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSupportModalOpen(false);
          }}
        >
          <div className="chat-modal-card">
            <div className="chat-modal-head">
              <h3>Báo cáo & Hỗ trợ an toàn</h3>
              <button
                type="button"
                className="chat-modal-close"
                onClick={() => setSupportModalOpen(false)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <p style={{ fontSize: "13.5px", color: "#334155", lineHeight: 1.55 }}>
              Cuộc trò chuyện này chưa phát sinh ca làm chính thức để mở khiếu nại tự
              động. Nếu cần xử lý tranh chấp ca làm đã nhận, hãy mở từ mục{" "}
              <strong>Công việc đang Ứng/Tuyển</strong> hoặc{" "}
              <strong>Lịch sử làm việc</strong>. Không chuyển tiền đặt cọc ngoài nền
              tảng!
            </p>
            <button
              type="button"
              className="chat-side-btn"
              onClick={() => {
                setSupportModalOpen(false);
                navigate("/applied");
              }}
            >
              Đi tới Công việc đang Ứng/Tuyển
            </button>
          </div>
        </div>
      )}

      {/* Modal Ứng tuyển / Mời nhận việc */}
      {requestModalConfig && (
        <JobRequestModal
          mode={requestModalConfig.mode}
          post={requestModalConfig.post}
          targetWorker={requestModalConfig.targetWorker}
          onClose={() => setRequestModalConfig(null)}
          onSuccess={() => {
            setRequestModalConfig(null);
            if (effectiveBoxId) {
              loadBoxMessages(effectiveBoxId, { scrollBottom: false });
            }
          }}
        />
      )}

      {/* Lightbox phóng to ảnh chat */}
      {lightboxUrl && (
        <div
          className="chat-lightbox-overlay"
          onClick={() => setLightboxUrl("")}
        >
          <img className="chat-lightbox-img" src={lightboxUrl} alt="Xem ảnh" />
        </div>
      )}

      {/* Mobile Drawer Sheet: Thông tin công việc */}
      {mobileInfoOpen && currentBox && (
        <div
          className="chat-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileInfoOpen(false);
          }}
        >
          <div className="chat-modal-card">
            <div className="chat-modal-head">
              <h3>Thông tin công việc</h3>
              <button
                type="button"
                className="chat-modal-close"
                onClick={() => setMobileInfoOpen(false)}
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>
            <div className="chat-info-peer">
              <AvatarBadge person={peer} size="lg" />
              <div style={{ minWidth: 0 }}>
                <div className="chat-info-peer-name">{peer.username}</div>
                <div className="chat-info-peer-meta">
                  {formatRoleLabel(peer)} • {peer.trust_score}% Uy tín
                </div>
              </div>
            </div>

            {activePost ? (
              <div className="chat-info-card">
                <div className="chat-info-job-title">{activePost.title}</div>
                <div className="chat-info-row">
                  <i className="bi bi-clock"></i>
                  <span>{formatShiftTime(activePost)}</span>
                </div>
                <div className="chat-info-row">
                  <i className="bi bi-cash-coin"></i>
                  <span>{formatWageText(activePost)}</span>
                </div>
                <div className="chat-info-row">
                  <i className="bi bi-geo-alt"></i>
                  <span>{activePost.work_address || "Chưa cập nhật địa chỉ"}</span>
                </div>
                {activePost.lat != null && activePost.lng != null && (
                  <ChatPostMiniMap lat={activePost.lat} lng={activePost.lng} />
                )}
              </div>
            ) : (
              <p className="chat-box-sub">Chưa gắn bài đăng công việc cụ thể.</p>
            )}

            <div className="chat-side-actions">
              <button
                type="button"
                className="chat-side-btn"
                onClick={() => {
                  setMobileInfoOpen(false);
                  handleOpenJobRequestModal();
                }}
              >
                <i className="bi bi-send-check"></i> Mời / Nhận việc
              </button>
              {activePost && (
                <button
                  type="button"
                  className="chat-side-btn"
                  onClick={() => {
                    setMobileInfoOpen(false);
                    setPostModalOpen(true);
                  }}
                >
                  <i className="bi bi-file-earmark-text"></i> Xem bài đăng gốc
                </button>
              )}
              <button
                type="button"
                className="chat-side-btn"
                onClick={() => {
                  setMobileInfoOpen(false);
                  handleDirections();
                }}
              >
                <i className="bi bi-geo-alt"></i> Chỉ đường đến quán
              </button>
              <button
                type="button"
                className="chat-side-btn danger"
                onClick={() => {
                  setMobileInfoOpen(false);
                  handleReportOrSupport();
                }}
              >
                <i className="bi bi-exclamation-triangle-fill"></i> Báo cáo / Hỗ trợ
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
