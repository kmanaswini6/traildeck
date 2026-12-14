import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, FileText, Printer, Sparkles } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { getCaseReport } from "../casesApi.js";
import { PageSkeleton } from "../components/Skeletons.jsx";
import { formatFieldLabel } from "../intelligenceLabels.js";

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
  if (!Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function OriginBadge({ kind, children }) {
  if (kind === "ai") {
    return (
      <span className="badge badge-ai">
        <Sparkles aria-hidden="true" />
        {children || "AI-generated"}
      </span>
    );
  }
  if (kind === "document") {
    return (
      <span className="badge badge-document">
        <FileText aria-hidden="true" />
        {children || "From document — verify"}
      </span>
    );
  }
  return <span className="badge">{children || "User-entered"}</span>;
}

function Section({ title, eyebrow, children }) {
  return (
    <section className="panel report-section" aria-label={title}>
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="section-title report-section-title">{title}</h2>
      {children}
    </section>
  );
}

function FactRow({ term, children }) {
  return (
    <div className="detail-row report-fact">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export default function ReportPage() {
  const { id } = useParams();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotFound(false);
    try {
      setReport(await getCaseReport(id));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(err instanceof ApiError ? err.message : "Could not load the case report.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load, reloadKey]);

  if (loading) {
    return (
      <main className="app-shell" id="main-content">
        <PageSkeleton label="Loading case report" />
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="app-shell" id="main-content">
        <div className="status-panel status-panel-empty">
          <div>
            <h1 className="page-title">Case not found</h1>
            <p>The case may have been deleted or belongs to another lawyer.</p>
          </div>
          <Link to="/cases" className="btn btn-quiet no-print">
            <ArrowLeft aria-hidden="true" />
            Back to cases
          </Link>
        </div>
      </main>
    );
  }

  if (error || !report) {
    return (
      <main className="app-shell" id="main-content">
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h1 className="page-title">Report unavailable</h1>
            <p>{error || "The report could not be loaded."}</p>
          </div>
          <button type="button" className="btn btn-quiet no-print" onClick={() => setReloadKey((n) => n + 1)}>
            Retry
          </button>
        </div>
      </main>
    );
  }

  const { case: caseInfo, client, counts } = report;
  const upcomingHearings = report.hearings.filter((h) => h.upcoming);
  const pastHearings = report.hearings.filter((h) => !h.upcoming);

  return (
    <main className="app-shell report-shell" id="main-content">
      <nav className="back-row no-print" aria-label="Breadcrumb">
        <Link to={`/cases/${id}`} className="back-link">
          <ArrowLeft aria-hidden="true" />
          Back to case
        </Link>
      </nav>

      <header className="report-header">
        <div>
          <p className="eyebrow">Case report</p>
          <h1 className="page-title">{caseInfo.title}</h1>
          <p className="page-subtitle">
            {caseInfo.caseNumber ? `Case ${caseInfo.caseNumber} · ` : ""}
            Generated {formatDateTime(report.generatedAt)}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary no-print"
          onClick={() => window.print()}
        >
          <Printer aria-hidden="true" />
          Print report
        </button>
      </header>

      <Section title="Case information" eyebrow="User-entered">
        <dl className="meta-list report-facts">
          <FactRow term="Status">{caseInfo.status.replaceAll("_", " ")}</FactRow>
          <FactRow term="Case type">{caseInfo.type || "—"}</FactRow>
          <FactRow term="Court">{caseInfo.court || "—"}</FactRow>
          <FactRow term="Opposing party">{caseInfo.opposingParty || "—"}</FactRow>
          <FactRow term="Created">{formatDateTime(caseInfo.createdAt)}</FactRow>
          <FactRow term="Last updated">{formatDateTime(caseInfo.updatedAt)}</FactRow>
        </dl>
      </Section>

      <Section title="Client" eyebrow="User-entered">
        {client ? (
          <dl className="meta-list report-facts">
            <FactRow term="Name">{client.name}</FactRow>
            <FactRow term="Email">{client.email || "—"}</FactRow>
            <FactRow term="Phone">{client.phone || "—"}</FactRow>
          </dl>
        ) : (
          <p className="empty-note">No client information recorded.</p>
        )}
      </Section>

      <Section title="Important dates" eyebrow="Provenance labelled per entry">
        {report.importantDates.length === 0 ? (
          <p className="empty-note">No important dates have been extracted from this case&apos;s documents yet.</p>
        ) : (
          <ul className="report-list">
            {report.importantDates.map((entry, index) => (
              <li key={`${entry.date}-${index}`} className="report-row">
                <strong>{entry.date}</strong>
                {entry.origin === "ai" ? (
                  <OriginBadge kind="ai">AI-generated — verify</OriginBadge>
                ) : (
                  <OriginBadge kind="document">Extracted, verify</OriginBadge>
                )}
                <span className="muted-small">{entry.documentName}</span>
                {entry.sourceExcerpt ? (
                  <blockquote className="source-excerpt">“{entry.sourceExcerpt}”</blockquote>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={`Documents (${report.documents.length})`} eyebrow="Uploads and processing">
        {report.documents.length === 0 ? (
          <p className="empty-note">No documents have been uploaded for this case.</p>
        ) : (
          <div className="report-docs">
            {report.documents.map((document) => (
              <article key={document.id} className="report-doc">
                <div className="report-doc-head">
                  <strong>{document.originalName}</strong>
                  <span className="muted-small">
                    {document.mimeType} · {formatSize(document.size)} · Uploaded {formatDateTime(document.createdAt)}
                  </span>
                  <span className="muted-small">
                    Processing: {document.status.replaceAll("_", " ")} · Semantic index:{" "}
                    {document.indexStatus.replaceAll("_", " ")}
                    {document.errorCode ? ` · Last error: ${document.errorCode}` : ""}
                  </span>
                </div>

                {document.summary ? (
                  <div className="report-doc-summary">
                    <OriginBadge kind="ai">AI-generated summary — verify</OriginBadge>
                    {document.summary.detailedSummary ? <p>{document.summary.detailedSummary}</p> : null}
                    {!document.summary.detailedSummary && document.summary.shortSummary ? (
                      <p>{document.summary.shortSummary}</p>
                    ) : null}
                    {document.summary.importantFacts?.length > 0 ? (
                      <ul>
                        {document.summary.importantFacts.map((fact, index) => (
                          <li key={index}>{fact}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}

                {document.extractedFields?.length > 0 ? (
                  <div className="report-doc-summary">
                    <OriginBadge kind="document">Extracted information — verify</OriginBadge>
                    <ul>
                      {document.extractedFields.map((field, index) => (
                        <li key={`${field.fieldName}-${index}`}>
                          <strong>{formatFieldLabel(field.fieldName)}:</strong> {field.value}
                          {field.confidence != null ? ` (${field.confidence}% confidence)` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </Section>

      <Section title="Hearings" eyebrow="User-entered">
        <h3 className="detail-heading">Upcoming ({upcomingHearings.length})</h3>
        {upcomingHearings.length === 0 ? (
          <p className="empty-note">No upcoming hearings.</p>
        ) : (
          <ul className="report-list">
            {upcomingHearings.map((hearing) => (
              <li key={hearing.id} className="report-row">
                <strong>{formatDateTime(hearing.hearingDate)}</strong>
                <span>{hearing.purpose || "Hearing"}{hearing.court ? ` · ${hearing.court}` : ""}</span>
                <span className="muted-small">{hearing.status.replaceAll("_", " ")}</span>
                {hearing.notes ? <p className="hearing-notes">{hearing.notes}</p> : null}
              </li>
            ))}
          </ul>
        )}
        <h3 className="detail-heading">Past ({pastHearings.length})</h3>
        {pastHearings.length === 0 ? (
          <p className="empty-note">No past hearings recorded.</p>
        ) : (
          <ul className="report-list">
            {pastHearings.map((hearing) => (
              <li key={hearing.id} className="report-row">
                <strong>{formatDateTime(hearing.hearingDate)}</strong>
                <span>{hearing.purpose || "Hearing"}{hearing.court ? ` · ${hearing.court}` : ""}</span>
                <span className="muted-small">{hearing.status.replaceAll("_", " ")}</span>
                {hearing.notes ? <p className="hearing-notes">{hearing.notes}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Case timeline" eyebrow="Chronology">
        {report.timeline.length === 0 ? (
          <p className="empty-note">No timeline events yet.</p>
        ) : (
          <ol className="report-timeline">
            {report.timeline.map((event, index) => (
              <li key={`${event.type}-${event.date}-${index}`} className="report-row">
                <strong>{formatDateTime(event.date)}</strong>
                <span>{event.title}</span>
                {event.type === "extracted_date" ? (
                  <OriginBadge kind="document">Extracted, verify</OriginBadge>
                ) : event.origin === "document" ? (
                  <OriginBadge kind="document" />
                ) : event.origin === "system" ? (
                  <OriginBadge>System</OriginBadge>
                ) : (
                  <OriginBadge>User-entered</OriginBadge>
                )}
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section title="Document completeness" eyebrow="Configured expectations">
        <p className="muted-small">{report.missingDocuments.label}</p>
        <ul className="report-list">
          {report.missingDocuments.expected.map((entry) => (
            <li key={entry.category} className="report-row">
              <strong>{entry.label}</strong>
              {entry.present ? (
                <span>Uploaded: {entry.documentNames.join(", ")}</span>
              ) : entry.dismissed ? (
                <span className="muted-small">Acknowledged — not flagged</span>
              ) : (
                <span className="muted-small">{report.missingDocuments.label}</span>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="AI activity" eyebrow="Case questions and answers">
        {report.aiActivity.length === 0 ? (
          <p className="empty-note">No case questions have been asked yet.</p>
        ) : (
          <div className="report-chat">
            {report.aiActivity.map((message) => (
              <article key={message.id} className="report-chat-message">
                <p className="ask-role">
                  {message.role === "USER" ? "Question" : "AI answer"}
                </p>
                <p className="ask-content">{message.content}</p>
                <p className="muted-small">{formatDateTime(message.createdAt)}</p>
              </article>
            ))}
          </div>
        )}
      </Section>

      <footer className="report-footer">
        <p>
          Generated {formatDateTime(report.generatedAt)} from TrailDeck records for case{" "}
          {caseInfo.caseNumber || caseInfo.title}. Extracted and AI-generated content is
          labelled and requires verification against the source documents. Counts:{" "}
          {counts.documents} documents ({counts.indexedDocuments} indexed) · {counts.hearings}{" "}
          hearings ({counts.upcomingHearings} upcoming).
        </p>
      </footer>
    </main>
  );
}
