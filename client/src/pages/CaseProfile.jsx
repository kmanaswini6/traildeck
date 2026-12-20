import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  FileSearch,
  FileText,
  Gavel,
  LayoutDashboard,
  Mail,
  Pencil,
  RefreshCw,
  Scale,
  Sparkles,
  Trash2,
  Users,
} from "../components/icons.jsx";
import { ApiError } from "../api.js";
import {
  deleteCase,
  getCase,
  getCaseIntelligence,
  listDocumentRequests,
} from "../casesApi.js";
import { listHearings } from "../hearingsApi.js";
import { listTasks } from "../tasksApi.js";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import OperationNotice from "../components/OperationNotice.jsx";
import DocumentsSection from "../components/DocumentsSection.jsx";
import AskCasePanel from "../components/AskCasePanel.jsx";
import HearingsSection from "../components/HearingsSection.jsx";
import TimelineSection from "../components/TimelineSection.jsx";
import MissingDocumentsSection from "../components/MissingDocumentsSection.jsx";
import TasksSection from "../components/TasksSection.jsx";
import DocumentRequestsSection from "../components/DocumentRequestsSection.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import { PageSkeleton } from "../components/Skeletons.jsx";
import {
  formatConflictDescription,
  formatExtractedFact,
  formatFieldLabel,
} from "../intelligenceLabels.js";

function OriginBadge({ origin }) {
  if (origin === "ai") {
    return (
      <span className="badge badge-ai">
        <Sparkles aria-hidden="true" />
        AI interpretation
      </span>
    );
  }
  return (
    <span className="badge badge-document">
      <FileText aria-hidden="true" />
      From document
    </span>
  );
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function CaseProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const documentsRef = useRef(null);
  const [caseRecord, setCaseRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const [askRefreshKey, setAskRefreshKey] = useState(0);
  const [timelineRefreshKey, setTimelineRefreshKey] = useState(0);
  const [caseIntel, setCaseIntel] = useState(null);
  const [intelLoading, setIntelLoading] = useState(true);
  const [intelError, setIntelError] = useState("");
  const [activeTab, setActiveTab] = useState(() =>
    window.location.hash.startsWith("#document-")
      ? "documents"
      : window.location.hash.startsWith("#hearing-")
        ? "hearings"
        : "overview"
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [caseSummary, setCaseSummary] = useState(null);
  const menuWrapRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotFound(false);
    try {
      const result = await getCase(id);
      setCaseRecord(result.case);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(err instanceof ApiError ? err.message : "Could not load the case.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadIntelligence = useCallback(async () => {
    setIntelLoading(true);
    setIntelError("");
    try {
      const intel = await getCaseIntelligence(id);
      setCaseIntel(intel);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      setIntelError(
        err instanceof ApiError ? err.message : "Could not load case intelligence."
      );
    } finally {
      setIntelLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
      loadIntelligence();
    }, 0);
    return () => clearTimeout(timer);
  }, [load, loadIntelligence]);

  // Lightweight aggregates for the summary cards / tab badges. Each section
  // still fetches its own full data; failures here only hide the counts.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [hearingsResult, pastResult, tasksResult, requestsResult] =
        await Promise.allSettled([
          listHearings(id, { when: "upcoming" }),
          listHearings(id, { when: "past" }),
          listTasks({ caseId: id, pageSize: 100 }),
          listDocumentRequests(id),
        ]);
      if (cancelled) return;
      const rows = (result) =>
        result.status === "fulfilled"
          ? result.value?.data || result.value?.tasks || []
          : [];
      const upcomingHearings = rows(hearingsResult);
      const pastHearings = rows(pastResult);
      const tasks = rows(tasksResult);
      const requests = rows(requestsResult);
      const nextHearing =
        upcomingHearings
          .filter((hearing) => hearing.status === "SCHEDULED")
          .sort((a, b) => new Date(a.hearingDate) - new Date(b.hearingDate))[0] || null;
      setCaseSummary({
        nextHearing,
        hearingCount: upcomingHearings.length + pastHearings.length,
        openTasks: tasks.filter(
          (task) => task.status === "PENDING" || task.status === "IN_PROGRESS"
        ),
        pendingRequestCount: requests.filter((request) => request.status === "REQUESTED")
          .length,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    function onDocumentClick(event) {
      if (!menuWrapRef.current?.contains(event.target)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocumentClick);
    return () => document.removeEventListener("mousedown", onDocumentClick);
  }, [menuOpen]);

  // Deep links (#document-…, #hearing-…) target sections inside tab pages;
  // switch to the owning tab so the target is actually visible.
  useEffect(() => {
    function syncTabToHash() {
      if (window.location.hash.startsWith("#document-")) setActiveTab("documents");
      else if (window.location.hash.startsWith("#hearing-")) setActiveTab("hearings");
    }
    window.addEventListener("hashchange", syncTabToHash);
    return () => window.removeEventListener("hashchange", syncTabToHash);
  }, []);

  useEffect(() => {
    if (activeTab !== "hearings" || !window.location.hash.startsWith("#hearing-")) {
      return undefined;
    }
    // Hearings load asynchronously, so the target may not exist yet when
    // the tab activates. Poll briefly and scroll once it renders.
    const targetId = window.location.hash.slice(1);
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      const target = document.getElementById(targetId);
      if (target) {
        target.scrollIntoView({ block: "start" });
        clearInterval(timer);
      } else if (tries > 50) {
        clearInterval(timer);
      }
    }, 100);
    return () => clearInterval(timer);
  }, [activeTab]);

  function handleSourceDocumentClick(event, documentId) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      !documentsRef.current?.openDocument
    ) {
      return;
    }
    event.preventDefault();
    setActiveTab("documents");
    documentsRef.current.openDocument(documentId);
  }

  async function confirmDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteCase(id);
      navigate("/cases", { state: { notice: `${title} was deleted.` } });
    } catch (err) {
      setDeleteError(
        err instanceof ApiError && err.code === "CASE_HAS_DOCUMENTS"
          ? "This case still has documents. Remove them first."
          : "Could not delete the case. Please try again."
      );
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <main className="app-shell case-shell" id="main-content">
        <PageSkeleton label="Loading case" />
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="app-shell case-shell" id="main-content">
        <div className="status-panel status-panel-empty">
          <span className="status-panel-icon" aria-hidden="true"><Scale /></span>
          <div>
            <h1 className="page-title">Case not found</h1>
            <p>The case may have been deleted or belongs to another lawyer.</p>
          </div>
          <Link to="/cases" className="btn btn-quiet">
            <ArrowLeft aria-hidden="true" />
            Back to cases
          </Link>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="app-shell case-shell" id="main-content">
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h1 className="page-title">Case unavailable</h1>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>Retry</button>
        </div>
      </main>
    );
  }

  const title = caseIntel?.caseTitle || caseRecord?.title || "Case";
  const totalDocuments = caseIntel?.totalDocuments || 0;
  const processedDocuments = caseIntel?.processedDocuments || 0;
  const failedDocuments = caseIntel?.failedDocuments || 0;
  const pendingDocuments = caseIntel?.pendingDocuments || 0;
  const processingDocuments = caseIntel?.processingDocuments || 0;
  const timeline = caseIntel?.timeline || [];
  const importantDates = caseIntel?.importantDates || [];
  const keyFacts = caseIntel?.keyFacts || [];
  const conflictFlags = caseIntel?.conflictFlags || [];
  const hasIntelligenceContent = Boolean(
    conflictFlags.length || timeline.length || importantDates.length || keyFacts.length
  );
  const openTasks = caseSummary?.openTasks || [];
  const dueSoonTasks = openTasks
    .filter((task) => task.dueAt)
    .sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt))
    .slice(0, 3);
  const caseTabs = [
    { id: "overview", label: "Overview", Icon: LayoutDashboard },
    { id: "documents", label: "Documents", Icon: FileText, badge: totalDocuments || null },
    { id: "hearings", label: "Hearings", Icon: Gavel, badge: caseSummary?.hearingCount || null },
    { id: "tasks", label: "Tasks", Icon: ClipboardList, badge: openTasks.length || null },
    {
      id: "requests",
      label: "Requests",
      Icon: Mail,
      badge: caseSummary?.pendingRequestCount || null,
    },
    { id: "ask", label: "Ask Case", Icon: Sparkles },
    { id: "timeline", label: "Timeline", Icon: CalendarDays },
    { id: "intel", label: "Intelligence", Icon: FileSearch },
  ];

  return (
    <main className="app-shell case-shell" id="main-content">
      <nav className="back-row" aria-label="Breadcrumb">
        <Link to="/cases" className="back-link">
          <ArrowLeft aria-hidden="true" />
          All cases
        </Link>
      </nav>

      <header className="app-header case-header">
        <div>
          <p className="eyebrow">Case {caseRecord?.caseNumber}</p>
          <div className="title-line">
            <h1 className="page-title">{title}</h1>
            <StatusBadge status={caseRecord?.status} />
          </div>
          <div className="header-meta">
            <span>
              <Users aria-hidden="true" />
              <Link className="text-link text-link-quiet" to={`/clients/${caseRecord?.clientId}`}>
                {caseRecord?.client?.name || "Client"}
              </Link>
            </span>
            {caseRecord?.court ? (
              <span><Building2 aria-hidden="true" />{caseRecord.court}</span>
            ) : null}
            {caseRecord?.type ? (
              <span><Scale aria-hidden="true" />{caseRecord.type}</span>
            ) : null}
          </div>
        </div>
        <div className="header-actions">
          <Link to={`/cases/${id}/report`} className="btn btn-quiet">
            <FileText aria-hidden="true" />
            Case report
          </Link>
          <Link to={`/cases/${id}/edit`} className="btn btn-quiet">
            <Pencil aria-hidden="true" />
            Edit
          </Link>
          <div className="case-more-wrap" ref={menuWrapRef}>
            <button
              type="button"
              className="btn btn-quiet"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              More
              <ChevronDown aria-hidden="true" />
            </button>
            {menuOpen ? (
              <div className="case-more-menu" role="menu" aria-label="More case actions">
                <button
                  type="button"
                  role="menuitem"
                  className="danger"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirming(true);
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  Delete case
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <OperationNotice />

      <div className="case-summary-strip" aria-label="Case summary">
        <button type="button" className="sum-card" onClick={() => setActiveTab("hearings")}>
          <small>Next hearing</small>
          <strong>
            {caseSummary?.nextHearing
              ? formatDateTime(caseSummary.nextHearing.hearingDate)
              : "Not scheduled"}
          </strong>
          <span>
            {caseSummary?.nextHearing
              ? [caseSummary.nextHearing.purpose || "Hearing", caseSummary.nextHearing.court]
                  .filter(Boolean)
                  .join(" · ")
              : "Schedule from the Hearings tab"}
          </span>
        </button>
        <button type="button" className="sum-card" onClick={() => setActiveTab("tasks")}>
          <small>Open tasks</small>
          <strong>{caseSummary ? `${openTasks.length} open` : "—"}</strong>
          <span>{dueSoonTasks[0] ? `Next: ${dueSoonTasks[0].title}` : "Nothing open right now"}</span>
        </button>
        <button type="button" className="sum-card" onClick={() => setActiveTab("requests")}>
          <small>Document requests</small>
          <strong>
            {caseSummary ? `${caseSummary.pendingRequestCount} pending` : "—"}
          </strong>
          <span>Waiting for client upload</span>
        </button>
        <button type="button" className="sum-card" onClick={() => setActiveTab("documents")}>
          <small>Documents</small>
          <strong>{totalDocuments} on record</strong>
          <span>
            {failedDocuments > 0
              ? `${failedDocuments} failed processing`
              : "All processed"}
          </span>
        </button>
      </div>

      <div className="case-tabs" role="tablist" aria-label="Case sections">
        {caseTabs.map(({ id: tabId, label, Icon, badge }) => (
          <button
            key={tabId}
            type="button"
            role="tab"
            aria-selected={activeTab === tabId}
            className={`case-tab${activeTab === tabId ? " active" : ""}`}
            onClick={() => setActiveTab(tabId)}
          >
            <Icon aria-hidden="true" />
            {label}
            {badge ? <span className="case-tab-badge">{badge}</span> : null}
          </button>
        ))}
      </div>

      <div className="case-tab-pages">
        <div className="case-tab-page" hidden={activeTab !== "overview"}>
          <section className="panel case-details-panel">
            <p className="eyebrow">Matter record</p>
            <h2 className="section-title">Case details</h2>
            <dl className="meta-list">
              <div>
                <dt>Client</dt>
                <dd><Link className="text-link" to={`/clients/${caseRecord?.clientId}`}>{caseRecord?.client?.name}</Link></dd>
              </div>
              <div>
                <dt>Court</dt>
                <dd>{caseRecord?.court || "—"}</dd>
              </div>
              <div>
                <dt>Type</dt>
                <dd>{caseRecord?.type || "—"}</dd>
              </div>
              <div>
                <dt>Opposing party</dt>
                <dd>{caseRecord?.opposingParty || "—"}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>{formatDate(caseRecord?.createdAt)}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{formatDate(caseRecord?.updatedAt)}</dd>
              </div>
            </dl>
          </section>

          <div className="case-overview-next-grid">
            <section className="panel" aria-label="Next hearing">
              <p className="eyebrow">Court dates</p>
              <h2 className="section-title">Next hearing</h2>
              {caseSummary?.nextHearing ? (
                <div className="case-overview-row">
                  <span>
                    <strong>{caseSummary.nextHearing.purpose || "Hearing"}</strong>
                    <small>
                      {formatDateTime(caseSummary.nextHearing.hearingDate)}
                      {caseSummary.nextHearing.court ? ` · ${caseSummary.nextHearing.court}` : ""}
                    </small>
                  </span>
                  <StatusBadge status={caseSummary.nextHearing.status} />
                </div>
              ) : (
                <p className="empty-note">No hearing is scheduled for this case yet.</p>
              )}
            </section>

            <section className="panel" aria-label="Due soon">
              <p className="eyebrow">Deadlines</p>
              <h2 className="section-title">Due soon</h2>
              {dueSoonTasks.length > 0 ? (
                dueSoonTasks.map((task) => (
                  <div key={task.id} className="case-overview-row">
                    <span>
                      <strong>{task.title}</strong>
                      <small>
                        {formatDateTime(task.dueAt)}
                        {task.priority ? ` · ${task.priority}` : ""}
                      </small>
                    </span>
                    <StatusBadge status={task.status} subtle />
                  </div>
                ))
              ) : (
                <p className="empty-note">No open tasks with due dates.</p>
              )}
            </section>
          </div>

          <MissingDocumentsSection caseId={id} refreshKey={askRefreshKey} />
        </div>

        <div className="case-tab-page" hidden={activeTab !== "documents"}>
          <DocumentsSection
            ref={documentsRef}
            caseId={id}
            onIntelligenceChange={() => {
              loadIntelligence();
              setAskRefreshKey((n) => n + 1);
              setTimelineRefreshKey((n) => n + 1);
            }}
          />
        </div>

        <div className="case-tab-page" hidden={activeTab !== "hearings"}>
          <HearingsSection
            caseId={id}
            onChanged={() => setTimelineRefreshKey((n) => n + 1)}
          />
        </div>

        <div className="case-tab-page" hidden={activeTab !== "tasks"}>
          <TasksSection fixedCaseId={id} />
        </div>

        <div className="case-tab-page" hidden={activeTab !== "requests"}>
          <DocumentRequestsSection caseId={id} />
        </div>

        <div className="case-tab-page" hidden={activeTab !== "ask"}>
          <AskCasePanel
            caseId={id}
            refreshKey={askRefreshKey}
            onSourceClick={handleSourceDocumentClick}
          />
        </div>

        <div className="case-tab-page" hidden={activeTab !== "timeline"}>
          <TimelineSection
            caseId={id}
            refreshKey={timelineRefreshKey}
            onSourceClick={handleSourceDocumentClick}
          />
        </div>

        <div className="case-tab-page" hidden={activeTab !== "intel"}>

          <section className="panel case-intelligence-panel" aria-label="Case intelligence">
            <div className="profile-heading intel-heading">
              <div>
                <p className="eyebrow">Across this matter</p>
                <h2 className="section-title">Case intelligence</h2>
                <p className="muted-small">
                  Facts are linked to their source documents. AI interpretations are marked separately.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={loadIntelligence}
                disabled={intelLoading}
              >
                <RefreshCw aria-hidden="true" />
                {intelLoading ? "Refreshing…" : "Refresh insights"}
              </button>
            </div>

            {intelLoading && !caseIntel ? (
              <div className="intel-loading" role="status" aria-live="polite">
                <span className="sr-only">Building case intelligence</span>
                <div className="stat-grid stat-grid-compact" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((item) => (
                    <div className="intel-stat" key={item}>
                      <span className="skeleton skeleton-line skeleton-line-strong" />
                      <span className="skeleton skeleton-line skeleton-line-short" />
                    </div>
                  ))}
                </div>
                <span className="skeleton skeleton-line" aria-hidden="true" />
                <span className="skeleton skeleton-line" aria-hidden="true" />
              </div>
            ) : null}

            {intelError ? (
              <div className="status-panel status-panel-error" role="alert">
                <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
                <div>
                  <h3 className="section-title">Intelligence unavailable</h3>
                  <p>{intelError}</p>
                </div>
                <button type="button" className="btn btn-quiet" onClick={loadIntelligence}>
                  Retry
                </button>
              </div>
            ) : null}

            {caseIntel && !intelError ? (
              <div className="intel-panel">
                <div className="intel-stats stat-grid stat-grid-compact">
                  <div className="intel-stat">
                    <span className="intel-stat-value">{totalDocuments}</span>
                    <span className="intel-stat-label">Documents</span>
                  </div>
                  <div className="intel-stat">
                    <span className="intel-stat-value">{processedDocuments}</span>
                    <span className="intel-stat-label">Processed</span>
                  </div>
                  <div className="intel-stat">
                    <span className="intel-stat-value">{pendingDocuments}</span>
                    <span className="intel-stat-label">Pending</span>
                  </div>
                  <div className="intel-stat">
                    <span className="intel-stat-value">{processingDocuments}</span>
                    <span className="intel-stat-label">Processing</span>
                  </div>
                  <div className={`intel-stat${failedDocuments > 0 ? " intel-stat-alert" : ""}`}>
                    <span className="intel-stat-value">{failedDocuments}</span>
                    <span className="intel-stat-label">Failed</span>
                  </div>
                </div>

                <div className="intel-overview">
                  <h3 className="detail-heading">Consolidated overview</h3>
                  {totalDocuments === 0 ? (
                    <p>No documents have been uploaded for this case yet. Upload a document to begin building the case record.</p>
                  ) : (
                    <p>
                      {processedDocuments} of {totalDocuments} documents have processed text.{" "}
                      {failedDocuments > 0
                        ? `${failedDocuments} document${failedDocuments === 1 ? "" : "s"} failed processing and need attention.`
                        : "No document processing failures are recorded."}{" "}
                      Entries below are aggregated per document; nothing is inferred at case level.
                    </p>
                  )}
                </div>

                {!hasIntelligenceContent ? (
                  <div className="empty-state compact-empty intelligence-empty">
                    <span className="empty-state-icon" aria-hidden="true"><FileText /></span>
                    <h3>{totalDocuments === 0 ? "No case intelligence yet" : "Intelligence is not available yet"}</h3>
                    <p>
                      {totalDocuments === 0
                        ? "Upload a document to begin building a source-linked case record."
                        : failedDocuments > 0
                          ? "Resolve document processing failures to make facts and dates available here."
                          : "Facts, dates, and source activity will appear after document processing completes."}
                    </p>
                  </div>
                ) : null}

                {conflictFlags.length > 0 ? (
                  <div className="intel-section conflict-section">
                    <div className="intel-section-heading">
                      <div>
                        <h3 className="detail-heading">Potential conflicts</h3>
                        <p className="muted-small">These flags are review prompts, not legal conclusions.</p>
                      </div>
                      <span className="count-badge count-badge-alert">{conflictFlags.length} to review</span>
                    </div>
                    <ul className="conflict-list">
                      {conflictFlags.map((flag, index) => (
                        <li key={`${flag.type}-${index}`} className="conflict-item">
                          <span className="conflict-icon" aria-hidden="true"><AlertTriangle /></span>
                          <div>
                            <strong>{formatConflictDescription(flag)}</strong>
                            <p className="muted-small">
                              {flag.date ? `Date: ${flag.date}. ` : ""}
                              {flag.fieldName ? `Field: ${formatFieldLabel(flag.fieldName)}. ` : ""}
                              {flag.values?.length > 0 ? `Values: ${flag.values.join(", ")}.` : ""}
                            </p>
                          </div>
                          <span className="badge badge-review">Needs human review</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {hasIntelligenceContent ? (
                <div className="intel-columns">
                  <div className="intel-section">
                    <div className="intel-section-heading">
                      <div>
                        <h3 className="detail-heading">Important dates</h3>
                        <p className="muted-small">Dates tied to a source excerpt.</p>
                      </div>
                      <span className="count-badge">{importantDates.length}</span>
                    </div>
                    {importantDates.length > 0 ? (
                      <ul className="insight-list">
                        {importantDates.map((entry, index) => (
                          <li key={`${entry.documentId}-${entry.date}-${index}`} className="insight-item">
                            <div className="insight-head">
                              <strong>{entry.date}</strong>
                              <OriginBadge origin={entry.origin} />
                            </div>
                            <a
                              className="source-link"
                              href={`#document-${entry.documentId}`}
                              onClick={(event) => handleSourceDocumentClick(event, entry.documentId)}
                            >
                              <FileText aria-hidden="true" />
                              {entry.documentName}
                            </a>
                            {entry.sourceExcerpt ? (
                              <blockquote className="source-excerpt">“{entry.sourceExcerpt}”</blockquote>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="empty-note">No important dates detected in processed documents.</p>
                    )}
                  </div>

                  <div className="intel-section">
                    <div className="intel-section-heading">
                      <div>
                        <h3 className="detail-heading">Key facts</h3>
                        <p className="muted-small">Extracted facts with document provenance.</p>
                      </div>
                      <span className="count-badge">{keyFacts.length}</span>
                    </div>
                    {keyFacts.length > 0 ? (
                      <ul className="insight-list">
                        {keyFacts.map((entry, index) => (
                          <li key={`${entry.documentId}-${index}`} className="insight-item">
                            <div className="insight-head">
                              <OriginBadge origin={entry.origin} />
                            </div>
                            <p>{formatExtractedFact(entry.fact)}</p>
                            <a
                              className="source-link"
                              href={`#document-${entry.documentId}`}
                              onClick={(event) => handleSourceDocumentClick(event, entry.documentId)}
                            >
                              <FileText aria-hidden="true" />
                              {entry.documentName}
                            </a>
                            {entry.sourceExcerpt ? (
                              <blockquote className="source-excerpt">“{entry.sourceExcerpt}”</blockquote>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="empty-note">No key facts detected yet.</p>
                    )}
                  </div>
                </div>
                ) : null}

                {timeline.length > 0 ? (
                  <div className="intel-section document-activity">
                    <div className="intel-section-heading">
                      <div>
                        <h3 className="detail-heading">Supporting document activity</h3>
                        <p className="muted-small">Documents and extracted entries in processing order.</p>
                      </div>
                      <span className="count-badge">{timeline.length}</span>
                    </div>
                    <ol className="timeline">
                      {timeline.map((entry) => (
                        <li key={entry.documentId} className="timeline-item">
                          <span className="timeline-marker" aria-hidden="true" />
                          <div className="timeline-content">
                            <div className="timeline-heading">
                              <a
                                className="source-link"
                                href={`#document-${entry.documentId}`}
                                onClick={(event) => handleSourceDocumentClick(event, entry.documentId)}
                              >
                                <FileText aria-hidden="true" />
                                {entry.documentName}
                              </a>
                              <StatusBadge status={entry.status} subtle />
                            </div>
                            {entry.processedAt ? (
                              <p className="muted-small">Processed {formatDateTime(entry.processedAt)}</p>
                            ) : null}
                            {entry.dates?.length > 0 ? (
                              <p className="muted-small">
                                <strong>Dates:</strong> {entry.dates.map((item) => item.date).join(", ")}
                              </p>
                            ) : null}
                            {entry.facts?.length > 0 ? (
                              <ul className="timeline-facts">
                                {entry.facts.slice(0, 5).map((fact, index) => (
                                  <li key={index}>
                                    <OriginBadge origin={fact.origin} />
                                    <span>{formatExtractedFact(fact.fact)}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="empty-note">No facts extracted from this document yet.</p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="panel provenance-panel">
            <p className="eyebrow">Reading intelligence</p>
            <h2 className="section-title">Source and interpretation</h2>
            <p className="muted-small">
              Keep the distinction visible when reviewing a matter.
            </p>
            <div className="provenance-row">
              <span className="badge badge-document">
                <FileText aria-hidden="true" />
                From document
              </span>
              <p>Quoted or extracted directly from the source file.</p>
            </div>
            <div className="provenance-row">
              <span className="badge badge-ai">
                <Sparkles aria-hidden="true" />
                AI interpretation
              </span>
              <p>Generated by AI and must be verified against the document.</p>
            </div>
          </section>
          <p className="muted-small">
            Document processing failures appear in the Documents tab with a
            retry action. Nothing is inferred when extraction fails.
          </p>
        </div>
      </div>

      {confirming ? (
        <ConfirmDialog
          title={`Delete ${title}?`}
          description={`This permanently deletes case ${caseRecord?.caseNumber}. Associated clients are not deleted.`}
          pending={deleting}
          error={deleteError}
          onCancel={() => setConfirming(false)}
          onConfirm={confirmDelete}
        />
      ) : null}
    </main>
  );
}
