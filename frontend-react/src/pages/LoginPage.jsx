import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";
import "../styles/login.css";

const API_BASE = "http://127.0.0.1:8000/api/auth";

export default function LoginPage() {
  const [isRegister, setIsRegister] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    const endpoint = isRegister ? "/register" : "/login";
    const body = isRegister
      ? { username: username.trim(), email: email.trim(), password }
      : { email: email.trim(), password };

    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) return alert(data.detail || "Thao tác thất bại");

      if (isRegister) {
        alert("Đăng ký thành công, mời bạn đăng nhập!");
        setIsRegister(false);
        setPassword("");
      } else {
        localStorage.setItem("access_token", data.access_token);
        navigate("/", { replace: true });
      }
    } catch {
      alert("Không thể kết nối tới Backend");
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    try {
      const res = await fetch(`${API_BASE}/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: credentialResponse.credential }),
      });
      const data = await res.json();
      if (!res.ok) return alert(data.detail || "Đăng nhập Google thất bại");

      localStorage.setItem("access_token", data.access_token);
      navigate("/", { replace: true });
    } catch {
      alert("Không thể kết nối tới Backend");
    }
  };

  return (
    <div className="login-page">
      <div className="login">
        <div className="auth-card active">
          <div className="auth-header">
            <div className="brand-logo"></div>
            <h2>{isRegister ? "Tạo Tài Khoản" : "Đăng Nhập"}</h2>
            <p>
              {isRegister
                ? "Đăng ký nhanh trong vài giây"
                : "Chào mừng bạn quay trở lại"}
            </p>
          </div>

          <form onSubmit={handleSubmit}>
            {isRegister && (
              <div className="input-group">
                <i className="bi bi-person input-icon"></i>
                <input
                  type="text"
                  placeholder="Tên hiển thị"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="input-group">
              <i className="bi bi-envelope input-icon"></i>
              <input
                type="email"
                placeholder="Địa chỉ Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="input-group">
              <i className="bi bi-lock input-icon"></i>
              <input
                type={showPass ? "text" : "password"}
                placeholder="Mật khẩu"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className={`toggle-password ${showPass ? "active" : ""}`}
                onClick={() => setShowPass(!showPass)}
              >
                <i className="bi bi-eye"></i>
              </button>
            </div>

            <button type="submit" className="btn-submit">
              {isRegister ? "Đăng Ký" : "Đăng Nhập"}
            </button>
          </form>

          <div className="divider">
            <span>hoặc</span>
          </div>

          <div style={{ display: "flex", justifyContent: "center" }}>
            <GoogleLogin
              onSuccess={handleGoogleSuccess}
              onError={() => alert("Đăng nhập Google thất bại")}
            />
          </div>

          <p className="switch-text">
            {isRegister ? "Đã có tài khoản? " : "Chưa có tài khoản? "}
            <a
              href="#switch"
              onClick={(e) => {
                e.preventDefault();
                setIsRegister(!isRegister);
              }}
            >
              {isRegister ? "Đăng nhập" : "Đăng ký ngay"}
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
