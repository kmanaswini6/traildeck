import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Briefcase, FileText, Gavel, LayoutDashboard, LogOut } from "./icons.jsx";
import { useAuth } from "../auth.jsx";

function initials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "TD";
  return parts
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

const NAV_ITEMS = [
  { to: "/portal", end: true, label: "Dashboard", Icon: LayoutDashboard },
  { to: "/portal/cases", label: "My Cases", Icon: Briefcase },
  { to: "/portal/documents", label: "Documents", Icon: FileText },
  { to: "/portal/hearings", label: "Hearings", Icon: Gavel },
];

// Client portal shell mirroring the lawyer workspace sidebar: same brand,
// side-nav, account card and sign-out patterns — restricted to the four
// client-facing sections.
export default function PortalLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="workspace">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <aside className="workspace-sidebar">
        <div className="sidebar-top">
          <NavLink to="/portal" className="brand" aria-label="TrailDeck client portal home">
            <img className="brand-logo" src="/logo.svg" alt="" aria-hidden="true" />
            <span className="brand-copy">
              <span className="brand-name">TrailDeck</span>
              <span className="brand-tagline">Client portal</span>
            </span>
          </NavLink>
          <button
            type="button"
            className="icon-button sidebar-mobile-signout"
            onClick={handleLogout}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut aria-hidden="true" />
          </button>
        </div>

        <nav className="side-nav" aria-label="Client portal navigation">
          <p className="nav-label">Your portal</p>
          {NAV_ITEMS.map(({ to, end, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                isActive ? "side-nav-link active" : "side-nav-link"
              }
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="account-card">
            <span className="avatar" aria-hidden="true">
              {initials(user?.name)}
            </span>
            <span className="account-copy">
              <span className="account-name">{user?.name}</span>
              <span className="account-meta">Client account</span>
            </span>
          </div>
          <button type="button" className="btn btn-quiet sidebar-signout" onClick={handleLogout}>
            <LogOut aria-hidden="true" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="workspace-main">
        <Outlet />
      </div>
    </div>
  );
}
