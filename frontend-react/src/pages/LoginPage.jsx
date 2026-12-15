import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";
import { useAuth } from "../context/auth-context.js";
import "../styles/login.css";

function PasswordInput({
  icon = "bi-lock",
  placeholder,
  value,
  onChange,
  disabled,
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="input-group">
      <i className={`bi ${icon} input-icon`}></i>
      <input
        type={visible ? "text" : "password"}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        disabled={disabled}
        required
      />
      <button
        type="button"
        className={`toggle-password ${visible ? "active" : ""}`}
        aria-label="Hiện/ẩn mật khẩu"
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
      >
        <i className="bi bi-eye-slash eye-off"></i>
        <i className="bi bi-eye eye-on"></i>
      </button>
    </div>
  );
}

export default function LoginPage() {
  const [isRegister, setIsRegister] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // State form Đăng Nhập
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // State form Đăng Ký
  const [username, setUsername] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [agreed, setAgreed] = useState(false);

  const navigate = useNavigate();
  const { login, register, loginWithGoogle } = useAuth();

  const switchMode = (nextRegister) => {
    setIsRegister(nextRegister);
    setFeedback(null);
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      await login({ email: loginEmail, password: loginPassword });
      navigate("/", { replace: true });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFeedback(null);

    if (regPassword.length < 8) {
      setFeedback({ type: "error", text: "Mật khẩu phải có ít nhất 8 ký tự" });
      return;
    }
    if (regPassword !== confirmPassword) {
      setFeedback({ type: "error", text: "Mật khẩu xác nhận không khớp!" });
      return;
    }

    setSubmitting(true);
    try {
      await register({
        username,
        email: regEmail,
        password: regPassword,
      });
      setLoginEmail(regEmail.trim());
      setUsername("");
      setRegEmail("");
      setRegPassword("");
      setConfirmPassword("");
      setAgreed(false);
      setIsRegister(false);
      setFeedback({
        type: "success",
        text: "Đăng ký thành công, mời bạn đăng nhập!",
      });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    if (submitting) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      await loginWithGoogle(credentialResponse.credential);
      navigate("/", { replace: true });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const socialButtons = (
    <div className="social-login">
      <div className="social-btn google" role="button" aria-label="Google">
        <i className="bi bi-google"></i>
        <GoogleLogin
          type="icon"
          shape="circle"
          size="large"
          containerProps={{ className: "g_id_signin" }}
          onSuccess={handleGoogleSuccess}
          onError={() =>
            setFeedback({ type: "error", text: "Đăng nhập Google thất bại" })
          }
        />
      </div>
    </div>
  );

  return (
    <div className="login-page">
      <div className="login">
        {!isRegister ? (
          /* Card Đăng Nhập */
          <div className="auth-card active" key="loginCard">
            <div className="auth-header">
              <div className="brand-logo"></div>
              <h2>Đăng Nhập</h2>
              <p>Chào mừng bạn quay trở lại</p>
            </div>

            {feedback && (
              <div className={`auth-alert ${feedback.type}`} role="alert">
                {feedback.text}
              </div>
            )}

            <form onSubmit={handleLoginSubmit}>
              <div className="input-group">
                <i className="bi bi-envelope input-icon"></i>
                <input
                  type="email"
                  placeholder="Email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <PasswordInput
                placeholder="Mật khẩu"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                disabled={submitting}
              />

              <a
                href="#forgot"
                className="forgot-password"
                onClick={(e) => {
                  e.preventDefault();
                  setFeedback({
                    type: "info",
                    text: "Tính năng đặt lại mật khẩu đang được phát triển.",
                  });
                }}
              >
                Quên mật khẩu?
              </a>

              <button type="submit" className="btn-submit" disabled={submitting}>
                {submitting ? "ĐANG ĐĂNG NHẬP..." : "ĐĂNG NHẬP"}
              </button>

              <div className="divider">
                <span>Hoặc đăng nhập bằng</span>
              </div>

              {socialButtons}

              <div className="switch-mode">
                Chưa có tài khoản?{" "}
                <a
                  href="#register"
                  onClick={(e) => {
                    e.preventDefault();
                    switchMode(true);
                  }}
                >
                  Đăng ký ngay
                </a>
              </div>
            </form>
          </div>
        ) : (
          /* Card Đăng Ký */
          <div className="auth-card active" key="registerCard">
            <div className="auth-header">
              <div className="brand-logo"></div>
              <h2>Đăng Ký</h2>
              <p>Tạo tài khoản mới để bắt đầu</p>
            </div>

            {feedback && (
              <div className={`auth-alert ${feedback.type}`} role="alert">
                {feedback.text}
              </div>
            )}

            <form onSubmit={handleRegisterSubmit}>
              <div className="input-group">
                <i className="bi bi-person input-icon"></i>
                <input
                  type="text"
                  placeholder="Họ và tên"
                  maxLength={50}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="input-group">
                <i className="bi bi-envelope input-icon"></i>
                <input
                  type="email"
                  placeholder="Email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <PasswordInput
                placeholder="Mật khẩu (tối thiểu 8 ký tự)"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                disabled={submitting}
              />

              <PasswordInput
                icon="bi-shield-lock"
                placeholder="Xác nhận mật khẩu"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={submitting}
              />

              <label className="terms-agreement">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  disabled={submitting}
                  required
                />
                <span>Tôi đồng ý với Điều khoản &amp; Chính sách bảo mật</span>
              </label>

              <button type="submit" className="btn-submit" disabled={submitting}>
                {submitting ? "ĐANG TẠO TÀI KHOẢN..." : "ĐĂNG KÝ"}
              </button>

              <div className="divider">
                <span>Hoặc đăng ký bằng</span>
              </div>

              {socialButtons}

              <div className="switch-mode">
                Đã có tài khoản?{" "}
                <a
                  href="#login"
                  onClick={(e) => {
                    e.preventDefault();
                    switchMode(false);
                  }}
                >
                  Đăng nhập
                </a>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
