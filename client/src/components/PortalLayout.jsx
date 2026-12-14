import { Outlet, useNavigate } from "react-router-dom";
import { LogOut } from "../components/icons.jsx";
import { useAuth } from "../auth.jsx";

// Separate, deliberately simple layout for the restricted client portal:
// no lawyer navigation, no workspace shortcuts — just identity + sign out.
export default function PortalLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="portal-shell">
      <header className="portal-header">
        <div className="portal-brand">
          <span className="brand-mark" aria-hidden="true">T</span>
          <span>
            <strong>TrailDeck</strong>
            <small>Client portal</small>
          </span>
        </div>
        <div className="portal-header-user">
          <span className="muted-small">{user?.name}</span>
          <button type="button" className="btn btn-quiet btn-small" onClick={handleLogout}>
            <LogOut aria-hidden="true" />
            Sign out
          </button>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
