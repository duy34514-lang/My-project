export default function QuickChat({ contacts, activeId, onSelect }) {
  return (
    <aside className="quick-chat">
      <div className="chat-header">
        <h3>Trò chuyện nhanh</h3>
        <p>Liên hệ gần đây</p>
      </div>

      <div className="chat-list">
        {contacts.map((contact) => (
          <div
            key={contact.id}
            className={`chat-item ${contact.id === activeId ? "active" : ""}`}
            onClick={() => onSelect(contact.id)}
          >
            <div className="avatar-status">
              <div className={`avatar ${contact.avatarClass}`}></div>
              {contact.online && <span className="online-dot"></span>}
            </div>
            <div className="chat-meta">
              <span className="chat-name">{contact.name}</span>
              <span className="chat-preview">{contact.preview}</span>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
