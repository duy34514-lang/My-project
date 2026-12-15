import { useCallback, useEffect, useState } from "react";
import {
  apiFetch,
  clearAccessToken,
  parseApiError,
  refreshSession,
  setAccessToken,
  setUnauthorizedHandler,
} from "../lib/api.js";
import { AuthContext } from "./auth-context.js";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const resetSession = useCallback(() => {
    clearAccessToken();
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(resetSession);
    return () => setUnauthorizedHandler(null);
  }, [resetSession]);

  useEffect(() => {
    let active = true;
    localStorage.removeItem("access_token");

    (async () => {
      const data = await refreshSession();
      if (!active) return;
      if (data?.user) {
        setUser(data.user);
      } else {
        resetSession();
      }
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [resetSession]);

  const login = useCallback(async ({ email, password }) => {
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      skipAuthRefresh: true,
      body: JSON.stringify({ email: email.trim(), password }),
    });
    if (!res.ok) {
      throw new Error(await parseApiError(res, "Đăng nhập thất bại"));
    }
    const data = await res.json();
    setAccessToken(data.access_token);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async ({ username, email, password }) => {
    const res = await apiFetch("/api/auth/register", {
      method: "POST",
      skipAuthRefresh: true,
      body: JSON.stringify({
        username: username.trim(),
        email: email.trim(),
        password,
      }),
    });
    if (!res.ok) {
      throw new Error(await parseApiError(res, "Đăng ký thất bại"));
    }
    return res.json();
  }, []);

  const loginWithGoogle = useCallback(async (credential) => {
    const res = await apiFetch("/api/auth/google", {
      method: "POST",
      skipAuthRefresh: true,
      body: JSON.stringify({ credential }),
    });
    if (!res.ok) {
      throw new Error(await parseApiError(res, "Đăng nhập Google thất bại"));
    }
    const data = await res.json();
    setAccessToken(data.access_token);
    setUser(data.user);
    return data.user;
  }, []);

  const updateUser = useCallback((nextFields) => {
    setUser((prev) => (prev ? { ...prev, ...nextFields } : prev));
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch("/api/auth/logout", {
        method: "POST",
        skipAuthRefresh: true,
      });
    } catch {
      // Clear local session state even when server is unreachable
    } finally {
      resetSession();
    }
  }, [resetSession]);

  const logoutAll = useCallback(async () => {
    const res = await apiFetch("/api/auth/logout-all", {
      method: "POST",
    });
    if (!res.ok) {
      throw new Error(
        await parseApiError(res, "Không thể đăng xuất tất cả thiết bị")
      );
    }
    resetSession();
  }, [resetSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        loginWithGoogle,
        updateUser,
        logout,
        logoutAll,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
