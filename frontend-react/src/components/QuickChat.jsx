import { apiUrl } from "../lib/api.js";

export default function QuickChat({
  boxes = [],
  loading = false,
  currentUserId = null,
  onSelectBox,
}) {
  return (
    <aside className="quick-chat">
      <div className="chat-header">
        <h3>Trò chuyện nhanh</h3>
        <p>Liên hệ gần đây</p>
      </div>

      <div className="chat-list">
        {loading && boxes.length === 0 && (
          <p style={{ padding: "10px 16px", fontSize: "12.5px", color: "#64748b" }}>
            Đang tải liên hệ...
          </p>
        )}

        {!loading && boxes.length === 0 && (
          <p style={{ padding: "10px 16px", fontSize: "12.5px", color: "#64748b" }}>
            Chưa có cuộc trò chuyện nào. Bấm &ldquo;Trò chuyện&rdquo; trên bài đăng để
            nhắn tin ngay.
          </p>
        )}

        {boxes.slice(0, 6).map((box) => {
          const peer = box.peer || {};
          const unread = Number(box.unread_count || 0) > 0;
          const previewPrefix =
            box.last_sender_id && box.last_sender_id === currentUserId ? "Bạn: " : "";
          const previewText = box.last_message
            ? `${previewPrefix}${box.last_message}`
            : "Bắt đầu trò chuyện...";

          return (
            <div
              key={box.id}
              className={`chat-item ${unread ? "active" : ""}`}
              onClick={() => onSelectBox?.(box.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectBox?.(box.id);
                }
              }}
            >
              <div className="avatar-status">
                <div className="avatar shirt-blue">
                  {peer.avatar_url ? (
                    <img
                      className="nav-avatar-img"
                      src={apiUrl(`/uploads/${peer.avatar_url}`)}
                      alt={peer.username || "Avatar"}
                    />
                  ) : (
                    <span className="qc-initial-letter">
                      {(peer.username || "U").trim().charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                {peer.is_online && <span className="online-dot"></span>}
                {unread && (
                  <span className="qc-unread-badge">{box.unread_count}</span>
                )}
              </div>
              <div className="chat-meta">
                <span className="chat-name">{peer.username || "Thành viên"}</span>
                <span
                  className="chat-preview"
                  style={unread ? { fontWeight: 700, color: "#0f172a" } : undefined}
                >
                  {previewText}
                </span>
              </div>
              {unread && (
                <span
                  className="invite-count qc-desktop-badge"
                  style={{ width: 20, height: 20, fontSize: 11 }}
                >
                  {box.unread_count}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
