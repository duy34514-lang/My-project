import { useState } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import TopNavbar from "./TopNavbar.jsx";
import Sidebar from "./Sidebar.jsx";
import "../styles/home.css";

const CURRENT_USER = {
  name: "Trần Văn An",
  role: "Người tìm việc",
};

export default function MainLayout() {
  const [keyword, setKeyword] = useState("");
  const navigate = useNavigate();

  const handleLogout = () => {
    localStorage.removeItem("access_token");
    navigate("/login", { replace: true });
  };

  return (
    <div className="app-shell">
      <TopNavbar
        keyword={keyword}
        onKeywordChange={setKeyword}
        onLogout={handleLogout}
      />

      <Sidebar user={CURRENT_USER} />

      <main className="main-workspace">
        <Outlet context={{ keyword }} />
      </main>
    </div>
  );
}
