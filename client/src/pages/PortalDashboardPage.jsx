import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Briefcase,
  FileText,
  Gavel,
  Scale,
} from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { useAuth } from "../auth.jsx";
import { getPortalDashboard } from "../portalApi.js";
import StatusBadge from "../components/StatusBadge.jsx";
import ActivityCalendar from "../components/ActivityCalendar.jsx";

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function firstName(name) {
  return String(name || "").trim().split(/\s+/).filter(Boolean)[0] || "";
}

const EMPTY_COUNTS = {
  totalCases: 0,
  activeCases: 0,
  upcomingHearings: 0,
  pendingDocumentRequests: 0,
};

export default function PortalDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await getPortalDashboard());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load your portal overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const counts = data?.counts || EMPTY_COUNTS;
  const recentCases = data?.recentCases || [];
  const upcomingHearings = data?.upcomingHearings || [];
  const pendingRequests = data?.pendingRequests || [];
  const welcomeName = firstName(data?.client?.name || user?.name);

  const cards = [
    { to: "/portal/cases", Icon: Briefcase, label: "Total cases", value: counts.totalCases, note: "Cases shared with you" },
    { to: "/portal/cases", Icon: Scale, label: "Active cases", value: counts.activeCases, note: "Open or in progress" },
    { to: "/portal/hearings", Icon: Gavel, label: "Upcoming hearings", value: counts.upcomingHearings, note: "Scheduled court dates" },
    {
      to: "/portal/documents",
      Icon: FileText,
      label: "Pending document requests",
      value: counts.pendingDocumentRequests,
      note: "Waiting for your upload",
      attention: counts.pendingDocumentRequests > 0,
    },
  ];

  return (
    <main className="app-shell dashboard-shell" id="main-content">
      <header className="app-header dashboard-header">
        <div>
          <p className="eyebrow">Client portal</p>
          <h1 className="page-title">
            Welcome{welcomeName ? `, ${welcomeName}` : ""}.
          </h1>
          <p className="page-subtitle">
            Your cases, court dates, and documents shared by your lawyer.
          </p>
        </div>
      </header>

      {error ? (
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true">
            <AlertTriangle />
          </span>
          <div>
            <h2 className="section-title">Overview unavailable</h2>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>
            Retry
          </button>
        </div>
      ) : null}

      {!error ? (
        <>
          <section className="stat-grid" aria-label="Portal summary">
            {cards.map(({ to, Icon, label, value, note, attention }) => (
              <Link
                key={label}
                to={to}
                className={`stat-card${attention && !loading ? " stat-card-attention" : ""}`}
              >
                <span className="stat-icon" aria-hidden="true">
                  <Icon />
                </span>
                <span className="stat-label">{label}</span>
                <span className="stat-value">
                  {loading ? <span className="skeleton skeleton-inline" aria-hidden="true" /> : value}
                </span>
                <span className="stat-note">{note}</span>
              </Link>
            ))}
          </section>

          <ActivityCalendar
            events={data?.calendarEvents || []}
            caseLink={(caseId) => `/portal/cases/${caseId}`}
          />

          <div className="dashboard-grid">
            <section className="panel dashboard-recent" aria-labelledby="recent-cases-title">
              <div className="profile-heading">
                <div>
                  <p className="eyebrow">Your matters</p>
                  <h2 id="recent-cases-title" className="section-title">
                    Recent case updates
                  </h2>
                </div>
                <Link to="/portal/cases" className="text-link text-link-quiet">
                  View all
                </Link>
              </div>

              {loading ? (
                <p className="muted-small" role="status">
                  Loading your cases…
                </p>
              ) : recentCases.length === 0 ? (
                <div className="empty-state compact-empty">
                  <span className="empty-state-icon" aria-hidden="true">
                    <Briefcase />
                  </span>
                  <h3>No cases yet</h3>
                  <p>Your lawyer has not added a case for you yet. New cases will appear here automatically.</p>
                </div>
              ) : (
                <ul className="recent-cases">
                  {recentCases.map((caseRecord) => (
                    <li key={caseRecord.id}>
                      <Link to={`/portal/cases/${caseRecord.id}`} className="recent-case">
                        <span className="recent-case-main">
                          <span className="recent-case-title">{caseRecord.title}</span>
                          <span className="recent-case-meta">
                            {caseRecord.caseNumber}
                            {caseRecord.court ? ` · ${caseRecord.court}` : ""}
                            {` · Updated ${formatDate(caseRecord.updatedAt)}`}
                          </span>
                        </span>
                        <StatusBadge status={caseRecord.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <aside className="dashboard-aside" aria-label="Upcoming hearings and pending requests">
              <section className="panel" aria-labelledby="upcoming-hearings-title">
                <div className="profile-heading">
                  <div>
                    <p className="eyebrow">Court calendar</p>
                    <h2 id="upcoming-hearings-title" className="section-title">
                      Upcoming hearings
                    </h2>
                  </div>
                  <Link to="/portal/hearings" className="text-link text-link-quiet">
                    View all
                  </Link>
                </div>
                {loading ? (
                  <p className="muted-small" role="status">
                    Loading hearings…
                  </p>
                ) : upcomingHearings.length === 0 ? (
                  <div className="empty-state compact-empty">
                    <span className="empty-state-icon" aria-hidden="true">
                      <Gavel />
                    </span>
                    <h3>No upcoming hearings</h3>
                    <p>Your next scheduled court date will appear here.</p>
                  </div>
                ) : (
                  <ul className="recent-cases">
                    {upcomingHearings.map((hearing) => (
                      <li key={hearing.id}>
                        <Link to={`/portal/cases/${hearing.caseId}`} className="recent-case">
                          <span className="recent-case-main">
                            <span className="recent-case-title">{hearing.purpose || "Hearing"}</span>
                            <span className="recent-case-meta">
                              {formatDateTime(hearing.hearingDate)}
                              {hearing.court ? ` · ${hearing.court}` : ""}
                              {hearing.caseTitle ? ` · ${hearing.caseTitle}` : ""}
                            </span>
                          </span>
                          <StatusBadge status={hearing.status} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="panel" aria-labelledby="pending-requests-title">
                <div className="profile-heading">
                  <div>
                    <p className="eyebrow">From your lawyer</p>
                    <h2 id="pending-requests-title" className="section-title">
                      Pending document requests
                    </h2>
                  </div>
                  <Link to="/portal/documents" className="text-link text-link-quiet">
                    View all
                  </Link>
                </div>
                {loading ? (
                  <p className="muted-small" role="status">
                    Loading requests…
                  </p>
                ) : pendingRequests.length === 0 ? (
                  <div className="empty-state compact-empty">
                    <span className="empty-state-icon" aria-hidden="true">
                      <FileText />
                    </span>
                    <h3>Nothing pending</h3>
                    <p>When your lawyer needs a document from you, it will appear here.</p>
                  </div>
                ) : (
                  <ul className="recent-cases">
                    {pendingRequests.map((request) => (
                      <li key={request.id}>
                        <Link to="/portal/documents" className="recent-case">
                          <span className="recent-case-main">
                            <span className="recent-case-title">{request.title}</span>
                            <span className="recent-case-meta">
                              {request.caseTitle || "Case"}
                              {request.dueDate ? ` · Due ${formatDate(request.dueDate)}` : ""}
                              {request.overdue ? " · Overdue" : ""}
                            </span>
                          </span>
                          <StatusBadge status={request.status} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </aside>
          </div>
        </>
      ) : null}
    </main>
  );
}
