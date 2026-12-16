const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

let accessToken = null;
let refreshPromise = null;
let unauthorizedHandler = null;

export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token) {
  accessToken = token || null;
}

export function clearAccessToken() {
  accessToken = null;
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export function apiUrl(path) {
  const raw = String(path || "").trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^\/uploads\/https?:\/\//i.test(raw)) {
    return raw.slice("/uploads/".length);
  }
  const normalized = raw.startsWith("/") ? raw : `/${raw}`;
  return `${API_BASE}${normalized}`;
}

export function mediaUrl(pathOrUrl) {
  const raw = String(pathOrUrl || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return apiUrl(`/uploads/${raw}`);
}

export async function parseApiError(res, fallback = "Có lỗi xảy ra, vui lòng thử lại") {
  const raw = await res.text();
  if (!raw) return `${fallback} (${res.status})`;

  try {
    const data = JSON.parse(raw);
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail) && data.detail.length > 0) {
      return data.detail.map((item) => item?.msg || JSON.stringify(item)).join("; ");
    }
    if (typeof data?.message === "string") return data.message;
  } catch {
    // Response is plain text or HTML (e.g. proxy/server 500)
  }

  return `${fallback} (${res.status})`;
}

/** Single-flight refresh to avoid rotating the same refresh cookie twice concurrently. */
export async function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(apiUrl("/api/auth/refresh"), {
          method: "POST",
          credentials: "include",
        });
        if (!res.ok) {
          clearAccessToken();
          return null;
        }
        const data = await res.json();
        setAccessToken(data.access_token);
        return data;
      } catch {
        return null;
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function apiFetch(path, options = {}) {
  const { _retried = false, skipAuthRefresh = false, headers = {}, ...rest } = options;
  const reqHeaders = new Headers(headers);

  if (
    rest.body !== undefined &&
    !(rest.body instanceof FormData) &&
    !reqHeaders.has("Content-Type")
  ) {
    reqHeaders.set("Content-Type", "application/json");
  }

  if (accessToken && !reqHeaders.has("Authorization")) {
    reqHeaders.set("Authorization", `Bearer ${accessToken}`);
  }

  let res;
  try {
    res = await fetch(apiUrl(path), {
      ...rest,
      headers: reqHeaders,
      credentials: "include",
    });
  } catch {
    throw new Error("Không thể kết nối tới máy chủ");
  }

  if (res.status === 401 && !_retried && !skipAuthRefresh) {
    const refreshed = await refreshSession();
    if (refreshed?.access_token) {
      return apiFetch(path, { ...options, _retried: true });
    }
    unauthorizedHandler?.();
  }

  return res;
}
