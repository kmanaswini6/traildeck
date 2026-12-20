import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  AlertTriangle,
  CalendarDays,
  Download,
  FileText,
  Gavel,
  Scale,
} from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { getPortalCase, getPortalDownloadUrl } from "../portalApi.js";
import PortalRequestsSection from "../components/PortalRequestsSection.jsx";
import StatusBadge from "../components/StatusBadge.jsx";

const TIMELINE_META = {
  case_created: { icon: Scale, label: "Case" },
  hearing: { icon: Gavel, label: "Hearing" },
  document_shared: { icon: FileText, label: "Document" },
  document_requested: { icon: CalendarDays, label: "Requested" },
};

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function PortalCasePage() {
  const { caseId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [downloadingId, setDownloadingId] = useState("");
  const [downloadError, setDownloadError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotFound(false);
    try {
      setData(await getPortalCase(caseId));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(err instanceof ApiError ? err.message : "Could not load this case.");
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function handleDownload(document) {
    setDownloadingId(document.id);
    setDownloadError("");
    try {
      const { downloadUrl } = await getPortalDownloadUrl(caseId, document.id);
      const link = window.document.createElement("a");
      link.href = downloadUrl;
      link.download = document.originalName || "document";
      link.target = "_blank";
      link.rel = "noopener";
      window.document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setDownloadError(
        err instanceof ApiError ? err.message : "This document could not be downloaded."
      );
    } finally {
      setDownloadingId("");
    }
  }

  if (loading) {
    return (
      <main className="app-shell" id="main-content">
        <p className="muted-small" role="status">Loading case…</p>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="app-shell" id="main-content">
        <div className="status-panel status-panel-empty">
          <div>
            <h1 className="page-title">Case not found</h1>
            <p>This case is not available in your portal.</p>
          </div>
          <Link to="/portal/cases" className="btn btn-quiet">
            <ArrowLeft aria-hidden="true" />
            My cases
          </Link>
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="app-shell" id="main-content">
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h1 className="page-title">Case unavailable</h1>
            <p>{error || "This case could not be loaded."}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>Retry</button>
        </div>
      </main>
    );
  }

  const { case: caseInfo, hearings, timeline = [], sharedDocuments } = data;

  return (
    <main className="app-shell" id="main-content">
      <nav className="back-row" aria-label="Breadcrumb">
        <Link to="/portal/cases" className="back-link">
          <ArrowLeft aria-hidden="true" />
          My cases
        </Link>
      </nav>

      <header className="app-header">
        <div>
          <p className="eyebrow">Case {caseInfo.caseNumber}</p>
          <div className="title-line">
            <h1 className="page-title">{caseInfo.title}</h1>
            <StatusBadge status={caseInfo.status} />
          </div>
          <p className="page-subtitle">
            {caseInfo.court ? `${caseInfo.court} · ` : ""}
            {caseInfo.type ? `${caseInfo.type} · ` : ""}
            {caseInfo.lawyer?.name ? `Advocate ${caseInfo.lawyer.name}` : ""}
          </p>
        </div>
      </header>

      <section className="panel" aria-label="Hearings">
        <div className="profile-heading">
          <div>
            <p className="eyebrow">Court dates</p>
            <h2 className="section-title">Hearings</h2>
          </div>
          <Link to="/portal/hearings" className="text-link text-link-quiet">
            All hearings
          </Link>
        </div>
        {hearings.length === 0 ? (
          <p className="empty-note">No hearings are scheduled right now.</p>
        ) : (
          <ul className="portal-hearing-list">
            {hearings.map((hearing) => (
              <li key={hearing.id} className="portal-hearing">
                <span className="document-icon" aria-hidden="true"><Gavel /></span>
                <span className="portal-doc-main">
                  <strong>{hearing.purpose || "Hearing"}</strong>
                  <span className="muted-small">
                    {formatDateTime(hearing.hearingDate)}
                    {hearing.court ? ` · ${hearing.court}` : ""}
                  </span>
                </span>
                <StatusBadge status={hearing.status} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel timeline-panel" aria-label="Case timeline">
        <div className="profile-heading">
          <div>
            <p className="eyebrow">Chronology</p>
            <h2 className="section-title">Case timeline</h2>
            <p className="muted-small">
              Key events for this case, in order. Only items shared with you are shown.
            </p>
          </div>
        </div>
        {timeline.length === 0 ? (
          <p className="empty-note">No timeline events yet.</p>
        ) : (
          <ol className="case-timeline">
            {timeline.map((event, index) => {
              const Meta = TIMELINE_META[event.type] || TIMELINE_META.case_created;
              const Icon = Meta.icon;
              return (
                <li
                  key={`${event.type}-${event.date}-${index}`}
                  className={`timeline-event${event.upcoming ? " is-upcoming" : ""}`}
                >
                  <span className="timeline-event-marker" aria-hidden="true">
                    <Icon />
                  </span>
                  <div className="timeline-event-body">
                    <div className="timeline-event-head">
                      <strong>{event.title}</strong>
                      <span className="badge badge-document">{Meta.label}</span>
                      {event.upcoming ? <span className="badge badge-ai">Upcoming</span> : null}
                    </div>
                    <p className="muted-small">
                      {formatDateTime(event.date)}
                      {event.court ? ` · ${event.court}` : ""}
                      {event.status ? ` · ${event.status.replaceAll("_", " ")}` : ""}
                      {event.documentName ? ` · ${event.documentName}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <PortalRequestsSection caseId={caseId} />

      <section className="panel" aria-label="Shared documents">
        <div className="profile-heading">
          <div>
            <p className="eyebrow">Shared by your lawyer</p>
            <h2 className="section-title">Documents</h2>
            <p className="muted-small">
              Only documents your lawyer has explicitly shared appear here.
            </p>
          </div>
        </div>

        {downloadError ? (
          <div className="inline-alert inline-alert-error" role="alert">
            <AlertTriangle aria-hidden="true" />
            <p>{downloadError}</p>
          </div>
        ) : null}

        {sharedDocuments.length === 0 ? (
          <div className="empty-state compact-empty">
            <span className="empty-state-icon" aria-hidden="true"><FileText /></span>
            <h3>No shared documents yet</h3>
            <p>When your lawyer shares a document, it will be available to download here.</p>
          </div>
        ) : (
          <ul className="portal-doc-list">
            {sharedDocuments.map((document) => (
              <li key={document.id} className="portal-doc-item">
                <span className="document-icon" aria-hidden="true"><FileText /></span>
                <span className="portal-doc-main">
                  <strong>{document.originalName}</strong>
                  <span className="muted-small">
                    {formatSize(document.size)}
                    {document.size ? " · " : ""}
                    {formatDateTime(document.createdAt)}
                    {document.category ? ` · ${document.category.label}` : ""}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-small"
                  disabled={downloadingId === document.id}
                  onClick={() => handleDownload(document)}
                >
                  <Download aria-hidden="true" />
                  {downloadingId === document.id ? "Preparing…" : "Download"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
