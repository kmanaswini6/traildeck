import { useCallback, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  AlertTriangle,
  Briefcase,
  CalendarPlus,
  ClipboardList,
  FileSearch,
  FileText,
  Gavel,
  Plus,
  Sparkles,
  Users,
} from "../components/icons.jsx";
import { useAuth } from "../auth.jsx";
import { getDashboard } from "../dashboardApi.js";
import { ApiError } from "../api.js";
import StatusBadge from "../components/StatusBadge.jsx";

const EMPTY_SUMMARY = {
  cases: 0,
  activeCases: 0,
  completedCases: 0,
  clients: 0,
  documents: 0,
  failed: 0,
};

function formatWhen(value) {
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

export default function DashboardPage() {
  const { user } = useAuth();
  const isLawyer = user?.role === "LAWYER";
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [recentCases, setRecentCases] = useState([]);
  const [upcomingHearings, setUpcomingHearings] = useState([]);
  const [recentDocuments, setRecentDocuments] = useState([]);
  const [recentAiActivity, setRecentAiActivity] = useState([]);
  const [potentiallyMissing, setPotentiallyMissing] = useState([]);
  const [tasksSummary, setTasksSummary] = useState(null);
  const [loading, setLoading] = useState(isLawyer);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await getDashboard();
      setSummary({
        cases: result.counts?.cases || 0,
        activeCases: result.counts?.activeCases || 0,
        completedCases: result.counts?.completedCases || 0,
        clients: result.counts?.clients || 0,
        documents: result.counts?.documents || 0,
        failed: result.counts?.failedDocuments || 0,
      });
      setRecentCases(result.recentCases || []);
      setUpcomingHearings(result.upcomingHearings || []);
      setRecentDocuments(result.recentDocuments || []);
      setRecentAiActivity(result.recentAiActivity || []);
      setPotentiallyMissing(result.potentiallyMissing || []);
      setTasksSummary(result.tasks || null);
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

  if (!isLawyer) return <Navigate to="/portal" replace />;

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
          <span className="stat-note">
            {loading ? "Matters on record" : `${summary.activeCases} active · ${summary.completedCases} completed`}
          </span>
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

        <aside className="dashboard-aside" aria-label="Upcoming and shortcuts">
          <section className="panel" aria-labelledby="upcoming-hearings-title">
            <div className="profile-heading">
              <div>
                <p className="eyebrow">Court calendar</p>
                <h2 id="upcoming-hearings-title" className="section-title">Upcoming hearings</h2>
              </div>
              <Link to="/cases" className="text-link text-link-quiet">All cases</Link>
            </div>
            {loading ? (
              <p className="muted-small" role="status">Loading hearings…</p>
            ) : upcomingHearings.length === 0 ? (
              <div className="empty-state compact-empty">
                <span className="empty-state-icon" aria-hidden="true"><Gavel /></span>
                <h3>No upcoming hearings</h3>
                <p>Open a case to schedule its next hearing.</p>
                <Link to="/cases" className="btn btn-quiet">
                  <CalendarPlus aria-hidden="true" />
                  Open a case
                </Link>
              </div>
            ) : (
              <ul className="recent-cases">
                {upcomingHearings.map((hearing) => (
                  <li key={hearing.id}>
                    <Link to={`/cases/${hearing.caseId}#hearing-${hearing.id}`} className="recent-case">
                      <span className="recent-case-main">
                        <span className="recent-case-title">{hearing.purpose || "Hearing"}</span>
                        <span className="recent-case-meta">
                          {formatWhen(hearing.hearingDate)}
                          {hearing.court ? ` · ${hearing.court}` : ""}
                          {` · ${hearing.caseTitle || "Case"}`}
                        </span>
                      </span>
                      <StatusBadge status={hearing.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="recent-ai-title">
            <div className="profile-heading">
              <div>
                <p className="eyebrow">Ask answers</p>
                <h2 id="recent-ai-title" className="section-title">Recent AI activity</h2>
              </div>
            </div>
            {loading ? (
              <p className="muted-small" role="status">Loading activity…</p>
            ) : recentAiActivity.length === 0 ? (
              <div className="empty-state compact-empty">
                <span className="empty-state-icon" aria-hidden="true"><Sparkles /></span>
                <h3>No answers yet</h3>
                <p>Ask a question inside a case to see grounded answers here.</p>
              </div>
            ) : (
              <ul className="recent-cases">
                {recentAiActivity.map((activity) => (
                  <li key={activity.id}>
                    <Link to={`/cases/${activity.caseId}`} className="recent-case">
                      <span className="recent-case-main">
                        <span className="recent-case-title">{activity.snippet}</span>
                        <span className="recent-case-meta">
                          {formatWhen(activity.createdAt)} · {activity.caseTitle || "Case"}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="dashboard-tasks-title">
            <div className="profile-heading">
              <div>
                <p className="eyebrow">Deadlines</p>
                <h2 id="dashboard-tasks-title" className="section-title">Tasks</h2>
              </div>
              <Link to="/tasks" className="text-link text-link-quiet">All tasks</Link>
            </div>
            {loading ? (
              <p className="muted-small" role="status">Loading tasks…</p>
            ) : !tasksSummary || (tasksSummary.dueTodayCount + tasksSummary.overdueCount + tasksSummary.upcoming.length) === 0 ? (
              <div className="empty-state compact-empty">
                <span className="empty-state-icon" aria-hidden="true"><ClipboardList /></span>
                <h3>Nothing due</h3>
                <p>No tasks are due today or overdue. Upcoming deadlines will appear here.</p>
              </div>
            ) : (
              <>
                <p className="muted-small" role="status">
                  {tasksSummary.overdueCount > 0 ? `${tasksSummary.overdueCount} overdue · ` : ""}
                  {tasksSummary.dueTodayCount} due today
                </p>
                <ul className="recent-cases">
                  {tasksSummary.upcoming.map((task) => (
                    <li key={task.id}>
                      <Link to={task.caseId ? `/cases/${task.caseId}` : "/tasks"} className="recent-case">
                        <span className="recent-case-main">
                          <span className="recent-case-title">{task.title}</span>
                          <span className="recent-case-meta">
                            {formatWhen(task.dueAt)} · {task.priority}
                            {task.caseTitle ? ` · ${task.caseTitle}` : ""}
                          </span>
                        </span>
                        {task.priority === "URGENT" || task.priority === "HIGH" ? (
                          <span className="count-badge count-badge-alert">{task.priority}</span>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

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

      <div className="dashboard-grid">
        <section className="panel dashboard-recent" aria-labelledby="recent-docs-title">
          <div className="profile-heading">
            <div>
              <p className="eyebrow">Library</p>
              <h2 id="recent-docs-title" className="section-title">Recent document activity</h2>
            </div>
            <Link to="/documents" className="text-link text-link-quiet">Search library</Link>
          </div>
          {loading ? (
            <p className="muted-small" role="status">Loading documents…</p>
          ) : recentDocuments.length === 0 ? (
            <div className="empty-state compact-empty">
              <span className="empty-state-icon" aria-hidden="true"><FileText /></span>
              <h3>No documents yet</h3>
              <p>Upload a document from a case to see recent activity here.</p>
            </div>
          ) : (
            <ul className="recent-cases">
              {recentDocuments.map((document) => (
                <li key={document.id}>
                  <Link to={`/cases/${document.caseId}#document-${document.id}`} className="recent-case">
                    <span className="recent-case-main">
                      <span className="recent-case-title">{document.originalName}</span>
                      <span className="recent-case-meta">
                        {formatWhen(document.createdAt)} · {document.caseTitle || "Case"}
                      </span>
                    </span>
                    <StatusBadge status={document.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel dashboard-recent" aria-labelledby="potentially-missing-title">
          <div className="profile-heading">
            <div>
              <p className="eyebrow">Completeness check</p>
              <h2 id="potentially-missing-title" className="section-title">
                Potentially missing documents
              </h2>
              <p className="muted-small">
                Potentially missing document based on configured expectations. This is an
                organizational aid, not a legal requirement.
              </p>
            </div>
          </div>
          {loading ? (
            <p className="muted-small" role="status">Checking expectations…</p>
          ) : potentiallyMissing.length === 0 ? (
            <div className="empty-state compact-empty">
              <span className="empty-state-icon" aria-hidden="true"><ClipboardList /></span>
              <h3>Nothing flagged</h3>
              <p>No active case is missing an expected document category right now.</p>
            </div>
          ) : (
            <ul className="recent-cases">
              {potentiallyMissing.map((entry) => (
                <li key={entry.caseId}>
                  <Link to={`/cases/${entry.caseId}`} className="recent-case">
                    <span className="recent-case-main">
                      <span className="recent-case-title">
                        {entry.caseTitle || "Case"}
                        {entry.caseNumber ? ` (${entry.caseNumber})` : ""}
                      </span>
                      <span className="recent-case-meta">
                        {entry.missing.map((m) => m.label).join(", ")}
                      </span>
                    </span>
                    <span className="count-badge count-badge-alert">
                      {entry.missing.length} potentially missing
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
        </>
      ) : null}
    </main>
  );
}
