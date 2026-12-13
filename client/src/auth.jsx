import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ApiError,
  loginRequest,
  registerRequest,
  setTokenProvider,
  setUnauthorizedHandler,
} from "./api.js";
import AuthLayout from "./components/AuthLayout.jsx";
import { focusFirstInvalidField } from "./formAccessibility.js";

const TOKEN_KEY = "traildeck.token";
const USER_KEY = "traildeck.user";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

function readUser() {
  const raw = sessionStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeSession(user, token) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

// Only allow same-origin, app-relative paths. Rejects absolute URLs,
// protocol-relative (//evil), schemes, and backslashes so a crafted `next`
// cannot send the user off-site after login.
// eslint-disable-next-line react/only-export-components
export function safeInternalPath(candidate, fallback = "/") {
  if (typeof candidate !== "string" || candidate.length === 0) return fallback;
  if (!candidate.startsWith("/")) return fallback;
  if (candidate.startsWith("//")) return fallback;
  if (candidate.includes("\\")) return fallback;
  if (/^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) return fallback;
  return candidate;
}

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => readUser());
  const [token, setToken] = useState(() => readToken());

  const clearAuth = useCallback(() => {
    clearSession();
    setUser(null);
    setToken(null);
  }, []);

  const login = useCallback(async (email, password) => {
    // Backend contract: 200 { user, token }.
    const data = await loginRequest(email, password);
    writeSession(data.user, data.token);
    setUser(data.user);
    setToken(data.token);
    return data.user;
  }, []);

  const register = useCallback(async (name, email, password) => {
    // Backend contract: 201 { user, token }, always with role CLIENT.
    const data = await registerRequest(name, email, password);
    writeSession(data.user, data.token);
    setUser(data.user);
    setToken(data.token);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    clearAuth();
  }, [clearAuth]);

  // The API layer reads the token through this provider so it never depends
  // on React state directly.
  useEffect(() => {
    setTokenProvider(() => readToken());
    return () => setTokenProvider(null);
  }, []);

  // Centralized 401 handling: clear the session exactly once, and only if the
  // failed request used the token that is still current. A stale request that
  // 401s after a newer login cannot wipe the newer session. Protected routes
  // then redirect declaratively, so there is no imperative, repeatable redirect.
  useEffect(() => {
    setUnauthorizedHandler(({ tokenUsed }) => {
      const current = readToken();
      if (!tokenUsed || !current || current !== tokenUsed) return;
      clearAuth();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearAuth]);

  const value = useMemo(
    () => ({ user, token, login, register, logout, clearAuth }),
    [user, token, login, register, logout, clearAuth]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return ctx;
}

export function ProtectedRoute() {
  const { token } = useAuth();
  const location = useLocation();

  if (!token) {
    if (location.pathname === "/") {
      return <Navigate to="/welcome" replace />;
    }
    const next = safeInternalPath(location.pathname + location.search);
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <Outlet />;
}

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeInternalPath(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to={next} replace />;
  }

  function validate() {
    const errors = {};
    const trimmed = email.trim();
    if (!trimmed) {
      errors.email = "Email is required.";
    } else if (!EMAIL_PATTERN.test(trimmed)) {
      errors.email = "Enter a valid email address.";
    }
    if (!password) {
      errors.password = "Password is required.";
    }
    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setFormError("");

    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstInvalidField(form);
      return;
    }

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(next, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") {
        const mapped = {};
        for (const detail of err.details) {
          if (detail && detail.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
        if (Object.keys(mapped).length === 0) {
          setFormError(err.message);
        } else {
          focusFirstInvalidField(form);
        }
      } else if (err instanceof ApiError && err.code === "INVALID_CREDENTIALS") {
        setFormError("Invalid email or password.");
      } else if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <section className="auth-panel" aria-labelledby="login-title">
        <p className="eyebrow">Welcome back</p>
        <h1 id="login-title" className="page-title">
          Sign in
        </h1>
        <p className="page-subtitle">
          Access your client files, matters, and document intelligence.
        </p>

        <form className="form" onSubmit={handleSubmit} noValidate>
          {formError ? (
            <p className="form-error" role="alert">
              {formError}
            </p>
          ) : null}

          <div className="field">
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              type="email"
              name="email"
              autoComplete="username"
              required
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
            />
            {fieldErrors.email ? (
              <p className="field-error" id="login-email-error">
                {fieldErrors.email}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              name="password"
              autoComplete="current-password"
              required
              maxLength={72}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={
                fieldErrors.password ? "login-password-error" : undefined
              }
            />
            {fieldErrors.password ? (
              <p className="field-error" id="login-password-error">
                {fieldErrors.password}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={submitting}
            aria-busy={submitting}
          >
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="auth-switch">
          New to TrailDeck?{" "}
          <Link to={next === "/" ? "/register" : `/register?next=${encodeURIComponent(next)}`}>
            Create a client account
          </Link>
        </p>
      </section>
    </AuthLayout>
  );
}
