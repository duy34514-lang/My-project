import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/auth-context.js";
import { useChat } from "../context/chat-context.js";
import { apiFetch, apiUrl, parseApiError } from "../lib/api.js";

const QUICK_EMOJIS = ["👍", "😊", "🙏", "🛵", "📍", "✅", "🔥", "❤️"];
const MAX_CHAT_IMG_BYTES = 5 * 1024 * 1024;
const MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024;

function formatTimeHm(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

export default function MobileQuickChatSheet({ boxId, onClose, onExpand }) {
  const { user } = useAuth();
  const { boxes, markBoxReadLocal, refreshBoxes, subscribe, upsertBox } = useChat();

  const [boxDetail, setBoxDetail] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sheetError, setSheetError] = useState("");
  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [callNotice, setCallNotice] = useState("");
  const [lightboxUrl, setLightboxUrl] = useState("");

  const scrollRef = useRef(null);
  const imgInputRef = useRef(null);
  const fileInputRef = useRef(null);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

  const markRead = useCallback(
    async (targetId) => {
      if (!targetId) return;
      markBoxReadLocal(targetId);
      try {
        await apiFetch(`/api/chat/boxes/${targetId}/read`, { method: "POST" });
      } catch {
        // Non-blocking
      }
    },
    [markBoxReadLocal]
  );

  useEffect(() => {
    if (!boxId) return undefined;
    let active = true;
    Promise.resolve().then(async () => {
      setLoading(true);
      setSheetError("");
      try {
        const res = await apiFetch(`/api/chat/boxes/${boxId}/messages?limit=50`);
        if (!res.ok) {
          throw new Error(await parseApiError(res, "Không tải được tin nhắn"));
        }
        const data = await res.json();
        if (!active) return;
        setBoxDetail(data.box);
        upsertBox(data.box);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        scrollToBottom();
        if (data.box?.unread_count > 0) {
          markRead(boxId);
        }
      } catch (err) {
        if (active) setSheetError(err.message || "Không tải được tin nhắn");
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [boxId, markRead, scrollToBottom, upsertBox]);

  useEffect(() => {
    return subscribe((event) => {
      if (event.type === "new_message" && event.box_id === boxId) {
        if (event.box) setBoxDetail(event.box);
        if (event.message) {
          setMessages((prev) =>
            prev.some((m) => m.id === event.message.id) ? prev : [...prev, event.message]
          );
          scrollToBottom();
          if (event.message.sender_id !== user?.id) {
            markRead(boxId);
          }
        }
      } else if (event.type === "messages_read" && event.box_id === boxId) {
        setMessages((prev) =>
          prev.map((m) =>
            event.reader_id === user?.id
              ? m.sender_id !== user?.id
                ? { ...m, is_read: true }
                : m
              : m.sender_id === user?.id
                ? { ...m, is_read: true }
                : m
          )
        );
      } else if (event.type === "presence") {
        setBoxDetail((prev) =>
          prev && prev.peer?.id === event.user_id
            ? { ...prev, peer: { ...prev.peer, is_online: Boolean(event.is_online) } }
            : prev
        );
      }
    });
  }, [boxId, markRead, scrollToBottom, subscribe, user?.id]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onEsc = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onEsc);
    };
  }, [onClose]);

  const activeBox =
    boxDetail && boxDetail.id === boxId
      ? boxDetail
      : boxes.find((b) => b.id === boxId) || null;
  const peer = activeBox?.peer || null;
  const activePost = activeBox?.active_post || null;

  const dispatchMessage = async (payload, restoreText = null) => {
    if (!boxId) return;
    setSending(true);
    setSheetError("");
    try {
      const res = await apiFetch(`/api/chat/boxes/${boxId}/messages`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, "Gửi tin nhắn thất bại"));
      }
      const created = await res.json();
      setMessages((prev) =>
        prev.some((m) => m.id === created.id) ? prev : [...prev, created]
      );
      refreshBoxes();
      scrollToBottom();
    } catch (err) {
      if (restoreText !== null) setDraftText(restoreText);
      setSheetError(err.message || "Gửi tin nhắn thất bại");
    } finally {
      setSending(false);
    }
  };

  const handleSendText = async (e) => {
    e?.preventDefault();
    if (sending || uploading) return;
    const text = draftText.trim();
    if (!text) return;
    if (text.length > 2000) {
      setSheetError("Tin nhắn tối đa 2000 ký tự.");
      return;
    }
    setDraftText("");
    setShowEmoji(false);
    await dispatchMessage({ message_type: "text", content: text }, text);
  };

  const handleUploadPick = async (e, kind) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const limit = kind === "image" ? MAX_CHAT_IMG_BYTES : MAX_CHAT_FILE_BYTES;
    if (file.size > limit) {
      setSheetError(kind === "image" ? "Ảnh tối đa 5 MB." : "Tệp tối đa 10 MB.");
      return;
    }
    setUploading(true);
    setSheetError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const up = await apiFetch("/api/uploads/chat-attachment", {
        method: "POST",
        body: fd,
      });
      if (!up.ok) {
        throw new Error(await parseApiError(up, "Tải tệp lên thất bại"));
      }
      const { item } = await up.json();
      await dispatchMessage({
        message_type: item?.media_type === "image" ? "image" : "file",
        content: "",
        attachment_url: item.path,
        attachment_name: item.original_name || file.name,
      });
    } catch (err) {
      setSheetError(err.message || "Không thể gửi tệp");
    } finally {
      setUploading(false);
    }
  };

  const handleSendGps = () => {
    if (sending || uploading) return;
    if (!navigator.geolocation) {
      setSheetError("Trình duyệt không hỗ trợ định vị GPS.");
      return;
    }
    setSending(true);
    setSheetError("");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await dispatchMessage({
          message_type: "location",
          content: "Vị trí hiện tại của tôi",
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      (geoErr) => {
        setSending(false);
        setSheetError(
          geoErr.code === 1
            ? "Bạn đã từ chối quyền truy cập GPS."
            : "Không thể lấy tọa độ GPS lúc này."
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleCallClick = () => {
    if (peer?.can_call && peer?.phone_number) {
      window.location.href = `tel:${peer.phone_number}`;
      return;
    }
    setCallNotice(
      "Số điện thoại chỉ hiển thị sau khi hai bên đã chấp nhận lời mời / đơn ứng tuyển."
    );
  };

  let lastOwnId = null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].sender_id === user?.id) {
      lastOwnId = messages[i].id;
      break;
    }
  }

  return (
    <div
      className="mqc-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Trò chuyện nhanh"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mqc-sheet">
        <div className="mqc-grabber">
          <span></span>
        </div>

        <header className="mqc-header">
          <div className="mqc-peer">
            <div className="chat-avatar-wrap">
              <div className="chat-avatar-circle">
                {peer?.avatar_url ? (
                  <img
                    src={apiUrl(`/uploads/${peer.avatar_url}`)}
                    alt={peer.username || "Avatar"}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                ) : (
                  <span>{(peer?.username || "U").trim().charAt(0).toUpperCase()}</span>
                )}
              </div>
              {peer?.is_online && <span className="chat-presence-dot" />}
            </div>
            <div className="mqc-peer-text">
              <strong>{peer?.username || "Cuộc trò chuyện"}</strong>
              <span>
                {peer?.role === "admin" ? "Quản trị viên" : "Thành viên"} •{" "}
                {peer?.is_online ? "Đang hoạt động" : "Ngoại tuyến"}
              </span>
            </div>
          </div>

          <div className="mqc-head-actions">
            <button
              type="button"
              className="mqc-icon-btn call"
              aria-label="Gọi điện"
              onClick={handleCallClick}
            >
              <i className="bi bi-telephone-fill"></i>
            </button>
            <button
              type="button"
              className="mqc-icon-btn"
              aria-label="Mở toàn màn hình"
              onClick={() => onExpand?.(boxId)}
            >
              <i className="bi bi-arrows-angle-expand"></i>
            </button>
            <button
              type="button"
              className="mqc-icon-btn"
              aria-label="Đóng"
              onClick={onClose}
            >
              <i className="bi bi-x-lg"></i>
            </button>
          </div>
        </header>

        {callNotice && (
          <div className="chat-inline-error" style={{ margin: "6px 12px 0" }}>
            <span>{callNotice}</span>
            <button type="button" onClick={() => setCallNotice("")}>
              ×
            </button>
          </div>
        )}

        {activePost && (
          <div className="mqc-job-bar">
            <span className="mqc-job-title">
              <i className="bi bi-briefcase-fill"></i>
              <span>{activePost.title}</span>
            </span>
            <span className="mqc-job-pill">
              {activePost.job_history_status === "working"
                ? "Đang làm việc"
                : activePost.status === "open"
                  ? "Đang mở"
                  : "Đã đóng"}
            </span>
          </div>
        )}

        <div ref={scrollRef} className="mqc-messages">
          {loading && <p className="chat-box-empty">Đang tải tin nhắn...</p>}
          {!loading && messages.length === 0 && !sheetError && (
            <p className="chat-box-empty">Chưa có tin nhắn. Hãy gửi lời chào!</p>
          )}
          {messages.map((msg) => {
            const isMine = msg.sender_id === user?.id;
            return (
              <div key={msg.id} className={`chat-msg-row ${isMine ? "mine" : "theirs"}`}>
                <div className="chat-msg-stack">
                  <div className="chat-msg-bubble-line">
                    <div className="chat-bubble">
                      {msg.message_type === "image" && msg.attachment_url && (
                        <img
                          className="chat-msg-image"
                          src={apiUrl(`/uploads/${msg.attachment_url}`)}
                          alt={msg.attachment_name || "Ảnh"}
                          onClick={() =>
                            setLightboxUrl(apiUrl(`/uploads/${msg.attachment_url}`))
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
                          <span className="chat-file-name">
                            {msg.attachment_name || "Tệp đính kèm"}
                          </span>
                        </a>
                      )}
                      {msg.message_type === "location" && msg.lat != null && (
                        <a
                          className="chat-loc-link"
                          href={`https://www.openstreetmap.org/?mlat=${msg.lat}&mlon=${msg.lng}#map=16/${msg.lat}/${msg.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <i className="bi bi-geo-alt-fill"></i> Lat {msg.lat} • Lng{" "}
                          {msg.lng}
                        </a>
                      )}
                      {msg.content && <span>{msg.content}</span>}
                    </div>
                  </div>
                  <span className="chat-msg-receipt">
                    {formatTimeHm(msg.created_at)}
                    {isMine && msg.id === lastOwnId
                      ? msg.is_read
                        ? " • Đã xem"
                        : " • Đã gửi"
                      : ""}
                  </span>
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
            onClick={handleSendGps}
          >
            <i className="bi bi-geo-alt-fill"></i> Gửi vị trí
          </button>
          <button
            type="button"
            className="chat-quick-chip"
            disabled={sending || uploading}
            onClick={() => dispatchMessage({ message_type: "text", content: "Dạ vâng anh!" })}
          >
            👍 Dạ vâng anh
          </button>
          <button
            type="button"
            className="chat-quick-chip"
            disabled={sending || uploading}
            onClick={() => dispatchMessage({ message_type: "text", content: "Em đang tới ạ" })}
          >
            Em đang tới
          </button>
          <button
            type="button"
            className="chat-quick-chip"
            disabled={sending || uploading}
            onClick={() => dispatchMessage({ message_type: "text", content: "Em đến nơi rồi ạ!" })}
          >
            Đến nơi rồi
          </button>
        </div>

        {sheetError && (
          <div className="chat-inline-error" style={{ margin: "4px 12px" }}>
            <span>{sheetError}</span>
            <button type="button" onClick={() => setSheetError("")}>
              ×
            </button>
          </div>
        )}

        <form className="mqc-composer" onSubmit={handleSendText}>
          <input
            ref={imgInputRef}
            type="file"
            className="chat-hidden-input"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => handleUploadPick(e, "image")}
          />
          <input
            ref={fileInputRef}
            type="file"
            className="chat-hidden-input"
            accept=".pdf,.txt,.docx,.xlsx"
            onChange={(e) => handleUploadPick(e, "file")}
          />

          {showEmoji && (
            <div className="chat-popover emoji" style={{ right: 56 }}>
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setDraftText((p) => `${p}${em}`);
                    setShowEmoji(false);
                  }}
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className="mqc-tool-ico"
            aria-label="Đính kèm tài liệu"
            disabled={uploading || sending}
            onClick={() => fileInputRef.current?.click()}
          >
            <i className="bi bi-plus-circle"></i>
          </button>
          <button
            type="button"
            className="mqc-tool-ico"
            aria-label="Gửi ảnh"
            disabled={uploading || sending}
            onClick={() => imgInputRef.current?.click()}
          >
            <i className="bi bi-camera"></i>
          </button>
          <button
            type="button"
            className="mqc-tool-ico"
            aria-label="Chia sẻ vị trí GPS"
            disabled={uploading || sending}
            onClick={handleSendGps}
          >
            <i className="bi bi-geo-alt"></i>
          </button>

          <div className="chat-input-pill">
            <input
              type="text"
              placeholder={uploading ? "Đang tải..." : "Nhập tin nhắn..."}
              value={draftText}
              disabled={uploading}
              onChange={(e) => setDraftText(e.target.value)}
            />
            <button
              type="button"
              className="chat-emoji-trigger"
              aria-label="Biểu tượng cảm xúc"
              onClick={() => setShowEmoji((p) => !p)}
            >
              <i className="bi bi-emoji-smile"></i>
            </button>
          </div>

          <button
            type="submit"
            className="mqc-send-circle"
            aria-label="Gửi tin nhắn"
            disabled={sending || uploading || !draftText.trim()}
          >
            <i className="bi bi-send-fill"></i>
          </button>
        </form>
      </div>

      {lightboxUrl && (
        <div className="chat-lightbox-overlay" onClick={() => setLightboxUrl("")}>
          <img className="chat-lightbox-img" src={lightboxUrl} alt="Ảnh chat" />
        </div>
      )}
    </div>
  );
}
