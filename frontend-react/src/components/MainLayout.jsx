import { useState } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import TopNavbar from "./TopNavbar.jsx";
import Sidebar from "./Sidebar.jsx";
import MobileBottomNav from "./MobileBottomNav.jsx";
import NotificationToasts from "./NotificationToasts.jsx";
import { useAuth } from "../context/auth-context.js";
import { ChatProvider } from "../context/ChatContext.jsx";
import { useChat } from "../context/chat-context.js";
import "../styles/home.css";

function MainShell() {
  const [keyword, setKeyword] = useState("");
  const [hideMobileNav, setHideMobileNav] = useState(false);
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { unreadMessages, adminBadgeCount } = useChat();

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className="app-shell">
      <TopNavbar
        user={user}
        keyword={keyword}
        onKeywordChange={setKeyword}
        onLogout={handleLogout}
        unreadChatCount={unreadMessages}
        adminBadgeCount={adminBadgeCount}
      />

      <Sidebar user={user} />

      <main className="main-workspace">
        <Outlet context={{ keyword, setHideMobileNav }} />
      </main>

      <NotificationToasts />
      <MobileBottomNav user={user} hidden={hideMobileNav} />
    </div>
  );
}

export default function MainLayout() {
  return (
    <ChatProvider>
      <MainShell />
    </ChatProvider>
  );
}
