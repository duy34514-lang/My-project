import { Routes, Route, Navigate } from "react-router-dom";
import MainLayout from "./components/MainLayout.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import HomePage from "./pages/HomePage.jsx";
import ChatPage from "./pages/ChatPage.jsx";
import HistoryPage from "./pages/HistoryPage.jsx";

function RequireAuth({ children }) {
  const token = localStorage.getItem("access_token");
  return token ? children : <Navigate to="/login" replace />;
}

function PlaceholderSection({ title }) {
  return (
    <section className="job-card">
      <h2 className="job-title">{title}</h2>
      <p className="author-sub">Nội dung đang được cập nhật.</p>
    </section>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      {/* Các trang bên trong dùng chung khung MainLayout */}
      <Route
        path="/"
        element={
          <RequireAuth>
            <MainLayout />
          </RequireAuth>
        }
      >
        <Route index element={<HomePage />} />
        <Route path="chat" element={<ChatPage />} />
        <Route
          path="saved"
          element={<PlaceholderSection title="Tin tuyển dụng đã lưu" />}
        />
        <Route
          path="wallet"
          element={<PlaceholderSection title="Ví tiền / Thanh toán" />}
        />
        <Route
          path="applied"
          element={<PlaceholderSection title="Công việc đang ứng tuyển" />}
        />
        <Route path="history" element={<HistoryPage />} />
        <Route
          path="invites"
          element={<PlaceholderSection title="Lời mời làm việc" />}
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
