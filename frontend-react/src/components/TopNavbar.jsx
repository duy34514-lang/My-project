import { Link, NavLink } from "react-router-dom";

export default function TopNavbar({ keyword, onKeywordChange, onLogout }) {
  return (
    <>
      {/* 1. Góc trên trái: Logo khối 3D */}
      <Link to="/" className="brand-cell" aria-label="Trang chủ">
        <div className="cube-logo" aria-label="Logo">
          <span className="face-top"></span>
          <span className="face-left"></span>
          <span className="face-right"></span>
        </div>
      </Link>

      {/* 2. Thanh điều hướng trên cùng */}
      <header className="top-navbar">
        <NavLink to="/" end className="icon-btn" aria-label="Trang chủ">
          <i className="bi bi-house-door"></i>
        </NavLink>

        <div className="search-box">
          <i className="bi bi-search"></i>
          <input
            type="search"
            placeholder="Tìm kiếm nhanh"
            aria-label="Tìm kiếm nhanh"
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
          />
        </div>

        <div className="navbar-actions">
          <NavLink to="/chat" className="icon-btn" aria-label="Tin nhắn">
            <i className="bi bi-chat-left-text"></i>
            <span className="notify-dot"></span>
          </NavLink>

          <button type="button" className="icon-btn" aria-label="Thông báo">
            <i className="bi bi-bell"></i>
            <span className="notify-count">1</span>
          </button>

          <div className="top-user-wrap" title="Trần Văn An">
            <div className="avatar sm"></div>
            <span className="notify-dot"></span>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={onLogout}
            title="Đăng xuất"
            aria-label="Đăng xuất"
          >
            <i className="bi bi-box-arrow-right"></i>
          </button>
        </div>
      </header>
    </>
  );
}
