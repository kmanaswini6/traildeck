import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Download, FileText } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { getPortalDownloadUrl, listPortalDocuments } from "../portalApi.js";
import PortalRequestsSection from "../components/PortalRequestsSection.jsx";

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

function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function PortalDocumentsPage() {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [downloadingId, setDownloadingId] = useState("");
  const [downloadError, setDownloadError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await listPortalDocuments();
      setDocuments(result.data || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load your documents.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function handleDownload(document) {
    setDownloadingId(document.id);
    setDownloadError("");
    try {
      const { downloadUrl } = await getPortalDownloadUrl(document.caseId, document.id);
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

  return (
    <main className="app-shell" id="main-content">
      <header className="app-header">
        <div>
          <p className="eyebrow">Client portal</p>
          <h1 className="page-title">Documents</h1>
          <p className="page-subtitle">
            Documents your lawyer has shared with you, and documents requested from you.
          </p>
        </div>
      </header>

      {error ? (
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true">
            <AlertTriangle />
          </span>
          <div>
            <h2 className="section-title">Documents unavailable</h2>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>
            Retry
          </button>
        </div>
      ) : null}

      {downloadError ? (
        <div className="inline-alert inline-alert-error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <p>{downloadError}</p>
        </div>
      ) : null}

      {loading ? (
        <p className="muted-small" role="status">
          Loading your documents…
        </p>
      ) : null}

      {!loading && !error ? (
        <section className="panel" aria-label="Shared documents">
          <div className="profile-heading">
            <div>
              <p className="eyebrow">Shared by your lawyer</p>
              <h2 className="section-title">Shared documents</h2>
              <p className="muted-small">
                Only documents your lawyer has explicitly shared appear here.
              </p>
            </div>
          </div>

          {documents.length === 0 ? (
            <div className="empty-state compact-empty">
              <span className="empty-state-icon" aria-hidden="true">
                <FileText />
              </span>
              <h3>No shared documents yet</h3>
              <p>When your lawyer shares a document, it will be available to download here.</p>
            </div>
          ) : (
            <ul className="portal-doc-list">
              {documents.map((document) => (
                <li key={document.id} className="portal-doc-item">
                  <span className="document-icon" aria-hidden="true">
                    <FileText />
                  </span>
                  <span className="portal-doc-main">
                    <strong>{document.originalName}</strong>
                    <span className="muted-small">
                      {formatSize(document.size)}
                      {document.size ? " · " : ""}
                      {formatDateTime(document.createdAt)}
                      {document.category ? ` · ${document.category.label}` : ""}
                    </span>
                    {document.caseTitle ? (
                      <span className="muted-small">
                        {document.caseId ? (
                          <Link to={`/portal/cases/${document.caseId}`}>{document.caseTitle}</Link>
                        ) : (
                          document.caseTitle
                        )}
                        {document.caseNumber ? ` (${document.caseNumber})` : ""}
                      </span>
                    ) : null}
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
      ) : null}

      <PortalRequestsSection />
    </main>
  );
}
