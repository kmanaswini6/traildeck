const TOKEN_KEY = "traildeck.token";
const USER_KEY = "traildeck.user";

let tokenProvider = null;
let unauthorizedHandler = null;

// Registered once by the auth module. Keeps this layer router-agnostic.
export function setTokenProvider(fn) {
  tokenProvider = fn;
}

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

export function getApiBaseUrl() {
  const base = import.meta.env.VITE_API_URL;
  if (!base) {
    throw new Error(
      "VITE_API_URL is not configured. Add it to client/.env (see client/.env.example)."
    );
  }
  return base.replace(/\/+$/, "");
}

export class ApiError extends Error {
  constructor({ status, code, message, details }) {
    super(message || "Request failed.");
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
  }
}

function toApiError(status, body) {
  const err = body && body.error ? body.error : {};
  return new ApiError({
    status,
    code: err.code || "UNKNOWN_ERROR",
    message: err.message || "Request failed.",
    details: err.details,
  });
}

let refreshPromise = null;

// Rotating-refresh attempt (HttpOnly refresh cookie). On success the new
// access token/user replace the stored copies and the caller may retry
// its original request exactly once.
async function tryRefreshSession() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-csrf-protection": "1" },
          credentials: "include",
        });
        if (!res.ok) return false;
        const data = await res.json().catch(() => null);
        if (!data?.token) return false;
        sessionStorage.setItem(TOKEN_KEY, data.token);
        if (data.user) sessionStorage.setItem(USER_KEY, JSON.stringify(data.user));
        return true;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

// The single place that calls fetch. tokenUsed is reported to the 401
// handler so a stale failed request can never clear a newer session.
export async function apiFetch(path, { method = "GET", body, auth = true, _retried = false } = {}) {
  const headers = { "Content-Type": "application/json", "x-csrf-protection": "1" };
  let tokenUsed = null;
  if (auth) {
    tokenUsed = tokenProvider ? tokenProvider() : sessionStorage.getItem(TOKEN_KEY);
    if (tokenUsed) {
      headers.Authorization = `Bearer ${tokenUsed}`;
    }
  }

  let res;
  try {
    res = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers,
      credentials: "include",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message: "Could not reach the server. Check your connection and retry.",
    });
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (res.status === 401 && auth && !_retried && !path.startsWith("/api/auth/")) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiFetch(path, { method, body, auth, _retried: true });
    }
  }
  if (res.status === 401 && auth && unauthorizedHandler) {
    unauthorizedHandler({ tokenUsed });
  }
  if (!res.ok) {
    throw toApiError(res.status, data);
  }
  return data;
}

export function loginRequest(email, password) {
  return apiFetch("/api/auth/login", {
    method: "POST",
    body: { email, password },
    auth: false,
  });
}

export function acceptInviteRequest(token, password) {
  return apiFetch("/api/auth/accept-invite", {
    method: "POST",
    body: { token, password },
    auth: false,
  });
}

export function registerRequest(name, email, password) {
  return apiFetch("/api/auth/register", {
    method: "POST",
    body: { name, email, password },
    auth: false,
  });
}
