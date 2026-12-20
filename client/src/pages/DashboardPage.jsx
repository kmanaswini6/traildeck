import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  AlertTriangle,
  Briefcase,
  ClipboardList,
  FileText,
  Gavel,
  Plus,
  Sparkles,
} from "../components/icons.jsx";
import { useAuth } from "../auth.jsx";
import { getDashboard } from "../dashboardApi.js";
import { ApiError } from "../api.js";
import StatusBadge from "../components/StatusBadge.jsx";
import ActivityCalendar from "../components/ActivityCalendar.jsx";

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

const CASE_FILTERS = [
  { value: "all", label: "All" },
  { value: "OPEN", label: "Open" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "CLOSED", label: "Closed" },
];

export default function DashboardPage() {
  const { user } = useAuth();
  const isLawyer = user?.role === "LAWYER";
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [recentCases, setRecentCases] = useState([]);
  const [upcomingHearings, setUpcomingHearings] = useState([]);
  const [recentDocuments, setRecentDocuments] = useState([]);
  const [potentiallyMissing, setPotentiallyMissing] = useState([]);
  const [recentAiActivity, setRecentAiActivity] = useState([]);
  const [tasksSummary, setTasksSummary] = useState(null);
  const [calendarEvents, setCalendarEvents] = useState([]);
  const [now] = useState(() => new Date());
  const [caseFilter, setCaseFilter] = useState("all");
  const [caseSearch, setCaseSearch] = useState("");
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
      setPotentiallyMissing(result.potentiallyMissing || []);
      setRecentAiActivity(result.recentAiActivity || []);
      setTasksSummary(result.tasks || null);
      setCalendarEvents(result.calendarEvents || []);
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

  const nextHearingByCase = useMemo(() => {
    const map = new Map();
    for (const hearing of upcomingHearings) {
      if (hearing.caseId && !map.has(hearing.caseId)) map.set(hearing.caseId, hearing);
    }
    return map;
  }, [upcomingHearings]);

  const visibleCases = useMemo(() => {
    const query = caseSearch.trim().toLowerCase();
    return recentCases.filter((caseRecord) => {
      if (caseFilter !== "all" && caseRecord.status !== caseFilter) return false;
      if (!query) return true;
      return [caseRecord.title, caseRecord.caseNumber, caseRecord.client?.name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [recentCases, caseFilter, caseSearch]);

  const agendaTasks = useMemo(() => {
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);
    return calendarEvents
      .filter((event) => {
        if (event.kind !== "TASK") return false;
        const date = new Date(event.date);
        return !Number.isNaN(date.getTime()) && date <= endOfToday;
      })
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .slice(0, 5);
  }, [calendarEvents, now]);

  if (!isLawyer) return <Navigate to="/portal" replace />;

  const nextHearing = upcomingHearings[0] || null;
  const overdueTasks = calendarEvents
    .filter((event) => event.kind === "TASK" && new Date(event.date) < now)
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  const attentionItems = [];
  if (tasksSummary?.overdueCount > 0) {
    attentionItems.push({
      key: "overdue",
      to: "/tasks",
      label: "Overdue",
      title: `${tasksSummary.overdueCount} task${tasksSummary.overdueCount === 1 ? "" : "s"} overdue`,
      meta: overdueTasks[0]?.title || "Open Tasks to review",
      neutral: false,
    });
  } else if (tasksSummary?.dueTodayCount > 0) {
    attentionItems.push({
      key: "due-today",
      to: "/tasks",
      label: "Due today",
      title: `${tasksSummary.dueTodayCount} task${tasksSummary.dueTodayCount === 1 ? "" : "s"} due today`,
      meta: agendaTasks[0]?.title || "Open Tasks to review",
      neutral: true,
    });
  }
  if (nextHearing) {
    attentionItems.push({
      key: "next-hearing",
      to: `/cases/${nextHearing.caseId}#hearing-${nextHearing.id}`,
      label: "Next hearing",
      title: formatWhen(nextHearing.hearingDate),
      meta: [
        nextHearing.purpose || "Hearing",
        nextHearing.court,
        nextHearing.caseTitle,
      ]
        .filter(Boolean)
        .join(" · "),
      neutral: true,
    });
  }
  if (!loading && summary.failed > 0) {
    attentionItems.push({
      key: "failed-docs",
      to: "/documents?status=FAILED",
      label: "Needs review",
      title: `${summary.failed} document${summary.failed === 1 ? "" : "s"} failed processing`,
      meta: "Retry processing or re-upload from the case",
      neutral: false,
    });
  }

  return (
    <main className="app-shell dashboard-shell" id="main-content">
      <header className="app-header dashboard-header">
        <div>
          <p className="eyebrow">Overview · {TODAY_LABEL}</p>
          <h1 className="page-title">{greeting()}, {firstName(user?.name)}.</h1>
          <p className="page-subtitle">
            What needs you today first — then your cases, calendar, and documents.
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
          {loading ? (
            <p className="muted-small" role="status">Loading your overview…</p>
          ) : attentionItems.length > 0 ? (
            <section className="attention-strip" aria-label="Needs attention">
              {attentionItems.map((item) => (
                <Link
                  key={item.key}
                  to={item.to}
                  className={`att-card${item.neutral ? " is-neutral" : ""}`}
                >
                  <span className="att-label">{item.label}</span>
                  <span className="att-title">{item.title}</span>
                  <span className="att-meta">{item.meta}</span>
                </Link>
              ))}
            </section>
          ) : (
            <section className="attention-strip" aria-label="Needs attention">
              <div className="att-card is-neutral">
                <span className="att-label">All clear</span>
                <span className="att-title">Nothing needs attention</span>
                <span className="att-meta">No overdue tasks, upcoming hearings, or failed documents.</span>
              </div>
            </section>
          )}

          <div className="kpi-strip" aria-label="Workspace summary">
            <Link to="/cases">
              <b>{loading ? "—" : summary.cases}</b> cases · {loading ? "—" : summary.activeCases} active · {loading ? "—" : summary.completedCases} completed
            </Link>
            <Link to="/clients">
              <b>{loading ? "—" : summary.clients}</b> clients
            </Link>
            <Link to="/documents">
              <b>{loading ? "—" : summary.documents}</b> documents
            </Link>
            <Link to="/tasks">
              <b>{loading || !tasksSummary ? "—" : tasksSummary.dueTodayCount}</b> tasks due today
              {tasksSummary?.overdueCount > 0 ? <> · <b>{tasksSummary.overdueCount}</b> overdue</> : null}
            </Link>
          </div>

          <div className="dashboard-grid">
            <section className="panel dashboard-recent" aria-labelledby="cases-title">
              <div className="profile-heading">
                <div>
                  <p className="eyebrow">Practice</p>
                  <h2 id="cases-title" className="section-title">Cases</h2>
                </div>
                <Link to="/cases" className="text-link text-link-quiet">
                  View all
                </Link>
              </div>

              <div className="case-filter-row" role="group" aria-label="Filter cases by status">
                {CASE_FILTERS.map((filter) => (
                  <button
                    key={filter.value}
                    type="button"
                    className={`filter-chip${caseFilter === filter.value ? " active" : ""}`}
                    aria-pressed={caseFilter === filter.value}
                    onClick={() => setCaseFilter(filter.value)}
                  >
                    {filter.label}
                  </button>
                ))}
                <input
                  className="case-search-input"
                  type="search"
                  value={caseSearch}
                  onChange={(event) => setCaseSearch(event.target.value)}
                  placeholder="Search title, number, client…"
                  aria-label="Search recent cases"
                />
              </div>

              {loading ? (
                <div className="recent-case-skeleton" role="status" aria-live="polite">
                  <span className="sr-only">Loading cases</span>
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

              {!loading && recentCases.length > 0 && visibleCases.length === 0 ? (
                <p className="empty-note" role="status">
                  No recent cases match this filter.{" "}
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      setCaseFilter("all");
                      setCaseSearch("");
                    }}
                  >
                    Clear filter
                  </button>
                </p>
              ) : null}

              {!loading && visibleCases.length > 0 ? (
                <ul className="recent-cases">
                  {visibleCases.map((caseRecord) => {
                    const nextHearingForCase = nextHearingByCase.get(caseRecord.id);
                    return (
                      <li key={caseRecord.id}>
                        <Link to={`/cases/${caseRecord.id}`} className="recent-case">
                          <span className="recent-case-main">
                            <span className="recent-case-title">{caseRecord.title}</span>
                            <span className="recent-case-meta">
                              {caseRecord.caseNumber}
                              {caseRecord.client?.name ? ` · ${caseRecord.client.name}` : ""}
                              {caseRecord.type ? ` · ${caseRecord.type}` : ""}
                              {` · ${formatUpdated(caseRecord.updatedAt)}`}
                            </span>
                          </span>
                          {nextHearingForCase ? (
                            <span className="next-hearing-chip">
                              Hearing {formatWhen(nextHearingForCase.hearingDate)}
                            </span>
                          ) : null}
                          <StatusBadge status={caseRecord.status} />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>

            <aside className="dashboard-aside" aria-label="Calendar and agenda">
              <ActivityCalendar
                events={calendarEvents}
                caseLink={(caseId) => `/cases/${caseId}`}
                stacked
              />

              <section className="panel" aria-labelledby="dashboard-agenda-title">
                <div className="profile-heading">
                  <div>
                    <p className="eyebrow">Deadlines</p>
                    <h2 id="dashboard-agenda-title" className="section-title">
                      Due today &amp; overdue
                    </h2>
                  </div>
                  <Link to="/tasks" className="text-link text-link-quiet">All tasks</Link>
                </div>
                {loading ? (
                  <p className="muted-small" role="status">Loading tasks…</p>
                ) : agendaTasks.length === 0 ? (
                  <div className="empty-state compact-empty">
                    <span className="empty-state-icon" aria-hidden="true"><ClipboardList /></span>
                    <h3>Nothing due</h3>
                    <p>No tasks are due today or overdue.</p>
                  </div>
                ) : (
                  <div>
                    {agendaTasks.map((task) => (
                      <Link
                        key={task.id}
                        to={task.caseId ? `/cases/${task.caseId}` : "/tasks"}
                        className="dash-agenda-item"
                      >
                        <span>
                          {task.title}
                          <small>
                            {formatWhen(task.date)}
                            {task.caseTitle ? ` · ${task.caseTitle}` : ""}
                            {task.priority ? ` · ${task.priority}` : ""}
                          </small>
                        </span>
                        {task.priority === "URGENT" || task.priority === "HIGH" ? (
                          <span className="count-badge count-badge-alert">{task.priority}</span>
                        ) : null}
                      </Link>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel" aria-labelledby="dashboard-upcoming-tasks-title">
                <div className="profile-heading">
                  <div>
                    <p className="eyebrow">Deadlines</p>
                    <h2 id="dashboard-upcoming-tasks-title" className="section-title">
                      Upcoming tasks
                    </h2>
                  </div>
                  <Link to="/tasks" className="text-link text-link-quiet">All tasks</Link>
                </div>
                {loading ? (
                  <p className="muted-small" role="status">Loading tasks…</p>
                ) : !tasksSummary?.upcoming?.length ? (
                  <div className="empty-state compact-empty">
                    <span className="empty-state-icon" aria-hidden="true"><ClipboardList /></span>
                    <h3>Nothing scheduled</h3>
                    <p>No upcoming task deadlines.</p>
                  </div>
                ) : (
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
                )}
              </section>

              <section className="panel" aria-labelledby="upcoming-hearings-title">
                <div className="profile-heading">
                  <div>
                    <p className="eyebrow">Court calendar</p>
                    <h2 id="upcoming-hearings-title" className="section-title">Upcoming hearings</h2>
                  </div>
                </div>
                {loading ? (
                  <p className="muted-small" role="status">Loading hearings…</p>
                ) : upcomingHearings.length === 0 ? (
                  <div className="empty-state compact-empty">
                    <span className="empty-state-icon" aria-hidden="true"><Gavel /></span>
                    <h3>No upcoming hearings</h3>
                    <p>Open a case to schedule its next hearing.</p>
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
            </aside>
          </div>

          <div className="dashboard-grid">
            <section className="panel dashboard-recent" aria-labelledby="recent-docs-title">
              <div className="profile-heading">
                <div>
                  <p className="eyebrow">Library</p>
                  <h2 id="recent-docs-title" className="section-title">Recent documents</h2>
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
              <p className="muted-small">
                Facts are drawn directly from your documents. AI summaries are
                interpretations and are always marked as such.
              </p>
            </section>
          </div>
        </>
      ) : null}
    </main>
  );
}
