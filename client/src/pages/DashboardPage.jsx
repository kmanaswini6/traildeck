import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Briefcase,
  FileSearch,
  FileText,
  Plus,
  Users,
} from "lucide-react";
import { useAuth } from "../auth.jsx";
import { listCases } from "../casesApi.js";
import { listClients } from "../clientsApi.js";
import { searchDocuments } from "../documentsApi.js";
import { ApiError } from "../api.js";
import StatusBadge from "../components/StatusBadge.jsx";

const EMPTY_SUMMARY = { cases: 0, clients: 0, documents: 0, failed: 0 };
const TODAY_LABEL = new Date().toLocaleDateString(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
});

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function firstName(name) {
  return String(name || "").trim().split(/\s+/)[0] || "there";
}

function formatUpdated(value) {
  if (!value) return "Recently updated";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently updated";
  return `Updated ${date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })}`;
}

function ClientHome({ user }) {
  return (
    <main className="app-shell" id="main-content">
      <header className="app-header">
        <div>
          <p className="eyebrow">Client portal</p>
          <h1 className="page-title">Welcome, {firstName(user?.name)}</h1>
          <p className="page-subtitle">
            Your account is active. Your lawyer manages your case records in
            this workspace.
          </p>
        </div>
      </header>

      <section className="panel client-home-panel" aria-label="Account details">
        <span className="avatar avatar-large" aria-hidden="true">
          {String(user?.name || "TD")
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0])
            .join("")
            .toUpperCase()}
        </span>
        <div>
          <p className="eyebrow">Signed in as</p>
          <h2 className="section-title">{user?.name}</h2>
          <dl className="detail-list detail-list-inline">
            <div className="detail-row">
              <dt>Email</dt>
              <dd>{user?.email}</dd>
            </div>
            <div className="detail-row">
              <dt>Account type</dt>
              <dd>Client</dd>
            </div>
          </dl>
        </div>
      </section>
    </main>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const isLawyer = user?.role === "LAWYER";
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [recentCases, setRecentCases] = useState([]);
  const [loading, setLoading] = useState(isLawyer);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [casesResult, clientsResult, documentsResult, failedResult] =
        await Promise.all([
          listCases({ page: 1, pageSize: 4, sortBy: "createdAt", order: "desc" }),
          listClients({ page: 1, pageSize: 1 }),
          searchDocuments({ page: 1, pageSize: 1 }),
          searchDocuments({ page: 1, pageSize: 1, status: "FAILED" }),
        ]);
      setSummary({
        cases: casesResult.total || 0,
        clients: clientsResult.total || 0,
        documents: documentsResult.total || 0,
        failed: failedResult.total || 0,
      });
      setRecentCases(casesResult.data || []);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load your workspace overview."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLawyer) return;
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [isLawyer, load, reloadKey]);

  if (!isLawyer) return <ClientHome user={user} />;

  return (
    <main className="app-shell dashboard-shell" id="main-content">
      <header className="app-header dashboard-header">
        <div>
          <p className="eyebrow">Overview · {TODAY_LABEL}</p>
          <h1 className="page-title">{greeting()}, {firstName(user?.name)}.</h1>
          <p className="page-subtitle">
            Your clients, matters, and document intelligence at a glance.
          </p>
        </div>
        <div className="header-actions">
          <Link to="/clients/new" className="btn btn-quiet">
            <Plus aria-hidden="true" />
            New client
          </Link>
          <Link to="/cases/new" className="btn btn-primary">
            <Plus aria-hidden="true" />
            New case
          </Link>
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
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => setReloadKey((current) => current + 1)}
          >
            Retry
          </button>
        </div>
      ) : null}

      {!error ? (
        <>
      <section className="stat-grid" aria-label="Workspace summary">
        <Link to="/cases" className="stat-card">
          <span className="stat-icon" aria-hidden="true"><Briefcase /></span>
          <span className="stat-label">Cases</span>
          <span className="stat-value">
            {loading ? <span className="skeleton skeleton-inline" aria-hidden="true" /> : summary.cases}
          </span>
          <span className="stat-note">Matters on record</span>
        </Link>
        <Link to="/clients" className="stat-card">
          <span className="stat-icon" aria-hidden="true"><Users /></span>
          <span className="stat-label">Clients</span>
          <span className="stat-value">
            {loading ? <span className="skeleton skeleton-inline" aria-hidden="true" /> : summary.clients}
          </span>
          <span className="stat-note">Client relationships</span>
        </Link>
        <Link to="/documents" className="stat-card">
          <span className="stat-icon" aria-hidden="true"><FileText /></span>
          <span className="stat-label">Documents</span>
          <span className="stat-value">
            {loading ? <span className="skeleton skeleton-inline" aria-hidden="true" /> : summary.documents}
          </span>
          <span className="stat-note">Across your matters</span>
        </Link>
        <Link
          to="/documents?status=FAILED"
          className={`stat-card${!loading && !error && summary.failed > 0 ? " stat-card-attention" : ""}`}
        >
          <span className="stat-icon" aria-hidden="true"><AlertTriangle /></span>
          <span className="stat-label">Needs review</span>
          <span className="stat-value">
            {loading ? <span className="skeleton skeleton-inline" aria-hidden="true" /> : summary.failed}
          </span>
          <span className="stat-note">Documents with failed processing</span>
        </Link>
      </section>

      <div className="dashboard-grid">
        <section className="panel dashboard-recent" aria-labelledby="recent-cases-title">
          <div className="profile-heading">
            <div>
              <p className="eyebrow">Practice</p>
              <h2 id="recent-cases-title" className="section-title">
                Recent cases
              </h2>
            </div>
            <Link to="/cases" className="text-link text-link-quiet">
              View all
            </Link>
          </div>

          {loading ? (
            <div className="recent-case-skeleton" role="status" aria-live="polite">
              <span className="sr-only">Loading recent cases</span>
              {[0, 1, 2].map((row) => (
                <div className="recent-case-skeleton-row" key={row} aria-hidden="true">
                  <span className="skeleton-document-copy">
                    <span className="skeleton skeleton-line skeleton-line-strong" />
                    <span className="skeleton skeleton-line skeleton-line-short" />
                  </span>
                  <span className="skeleton skeleton-pill" />
                </div>
              ))}
            </div>
          ) : null}

          {!loading && recentCases.length === 0 ? (
            <div className="empty-state compact-empty">
              <span className="empty-state-icon" aria-hidden="true">
                <Briefcase />
              </span>
              <h3>No cases yet</h3>
              <p>Create your first matter to begin building the record.</p>
              <Link to="/cases/new" className="btn btn-quiet">
                Create a case
              </Link>
            </div>
          ) : null}

          {!loading && recentCases.length > 0 ? (
            <ul className="recent-cases">
              {recentCases.map((caseRecord) => (
                <li key={caseRecord.id}>
                  <Link to={`/cases/${caseRecord.id}`} className="recent-case">
                    <span className="recent-case-main">
                      <span className="recent-case-title">{caseRecord.title}</span>
                      <span className="recent-case-meta">
                        {caseRecord.caseNumber}
                        {caseRecord.client?.name ? ` · ${caseRecord.client.name}` : ""}
                        {` · ${formatUpdated(caseRecord.updatedAt)}`}
                      </span>
                    </span>
                    <StatusBadge status={caseRecord.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <aside className="dashboard-aside" aria-label="Shortcuts">
          <section className="panel quick-panel">
            <p className="eyebrow">Shortcuts</p>
            <h2 className="section-title">Start here</h2>
            <ul className="quick-actions">
              <li>
                <Link to="/clients/new" className="quick-action">
                  <span className="quick-action-icon" aria-hidden="true"><Users /></span>
                  <span>
                    <strong>Add a client</strong>
                    <small>Keep contact records current.</small>
                  </span>
                </Link>
              </li>
              <li>
                <Link to="/cases/new" className="quick-action">
                  <span className="quick-action-icon" aria-hidden="true"><Briefcase /></span>
                  <span>
                    <strong>Open a case</strong>
                    <small>Connect a matter to a client.</small>
                  </span>
                </Link>
              </li>
              <li>
                <Link to="/documents" className="quick-action">
                  <span className="quick-action-icon" aria-hidden="true"><FileSearch /></span>
                  <span>
                    <strong>Search documents</strong>
                    <small>Find extracted text and summaries.</small>
                  </span>
                </Link>
              </li>
            </ul>
          </section>

          <section className="workspace-note">
            <p className="eyebrow">Document intelligence</p>
            <p>
              Facts are drawn directly from your documents. AI summaries are
              interpretations and are always marked as such.
            </p>
          </section>
        </aside>
      </div>
        </>
      ) : null}
    </main>
  );
}
