import { NavLink, Outlet } from "react-router-dom";
import {
  Briefcase,
  ClipboardList,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Users,
} from "../components/icons.jsx";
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

export default function AppLayout() {
  const { user, logout } = useAuth();
  const isLawyer = user?.role === "LAWYER";

  return (
    <div className="workspace">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <aside className="workspace-sidebar">
        <div className="sidebar-top">
          <NavLink to="/" className="brand" aria-label="TrailDeck home">
            <span className="brand-mark" aria-hidden="true">
              T
            </span>
            <span className="brand-copy">
              <span className="brand-name">TrailDeck</span>
              <span className="brand-tagline">Legal workspace</span>
            </span>
          </NavLink>
          <button
            type="button"
            className="icon-button sidebar-mobile-signout"
            onClick={logout}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut aria-hidden="true" />
          </button>
        </div>

        {isLawyer ? (
          <nav className="side-nav" aria-label="Main navigation">
            <p className="nav-label">Practice</p>
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                isActive ? "side-nav-link active" : "side-nav-link"
              }
            >
              <LayoutDashboard aria-hidden="true" />
              <span>Overview</span>
            </NavLink>
            <NavLink
              to="/clients"
              className={({ isActive }) =>
                isActive ? "side-nav-link active" : "side-nav-link"
              }
            >
              <Users aria-hidden="true" />
              <span>Clients</span>
            </NavLink>
            <NavLink
              to="/cases"
              className={({ isActive }) =>
                isActive ? "side-nav-link active" : "side-nav-link"
              }
            >
              <Briefcase aria-hidden="true" />
              <span>Cases</span>
            </NavLink>
            <NavLink
              to="/documents"
              className={({ isActive }) =>
                isActive ? "side-nav-link active" : "side-nav-link"
              }
            >
              <FileSearch aria-hidden="true" />
              <span>Documents</span>
            </NavLink>
            <NavLink
              to="/tasks"
              className={({ isActive }) =>
                isActive ? "side-nav-link active" : "side-nav-link"
              }
            >
              <ClipboardList aria-hidden="true" />
              <span>Tasks</span>
            </NavLink>
          </nav>
        ) : null}

        <div className="sidebar-footer">
          <div className="account-card">
            <span className="avatar" aria-hidden="true">
              {initials(user?.name)}
            </span>
            <span className="account-copy">
              <span className="account-name">{user?.name}</span>
              <span className="account-meta">
                {isLawyer ? "Lawyer account" : "Client account"}
              </span>
            </span>
          </div>
          <button type="button" className="btn btn-quiet sidebar-signout" onClick={logout}>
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
