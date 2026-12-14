import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CalendarDays, FileText, Gavel, Scale } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { getCaseTimeline } from "../casesApi.js";

const TYPE_META = {
  case_created: { icon: Scale, label: "Case" },
  document_uploaded: { icon: FileText, label: "Document" },
  hearing: { icon: Gavel, label: "Hearing" },
  extracted_date: { icon: CalendarDays, label: "Extracted date" },
};

const ORIGIN_LABELS = {
  system: "System",
  user: "Added by you",
  document: "From document",
};

function formatEventDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function TimelineSection({ caseId, refreshKey = 0, onSourceClick }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await getCaseTimeline(caseId);
      setEvents(result.events || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the case timeline.");
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (refreshKey === 0) return undefined;
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [refreshKey, load]);

  function renderTarget(event) {
    if (event.target?.kind === "document") {
      return (
        <a
          className="source-link"
          href={`#document-${event.target.documentId}`}
          onClick={(click) => onSourceClick?.(click, event.target.documentId)}
        >
          Open document
        </a>
      );
    }
    if (event.target?.kind === "hearing") {
      return (
        <a className="source-link" href={`#hearing-${event.target.hearingId}`}>
          View hearing
        </a>
      );
    }
    return null;
  }

  return (
    <section className="panel timeline-panel" aria-label="Case timeline">
      <div className="profile-heading">
        <div>
          <p className="eyebrow">Chronology</p>
          <h2 className="section-title">Case timeline</h2>
          <p className="muted-small">
            Case events, documents, hearings, and dates extracted from documents — extracted
            dates are heuristic and marked for verification.
          </p>
        </div>
      </div>

      {loading ? (
        <p className="muted-small" role="status">Loading timeline…</p>
      ) : null}

      {error ? (
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h3 className="section-title">Timeline unavailable</h3>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>
            Retry
          </button>
        </div>
      ) : null}

      {!loading && !error && events.length === 0 ? (
        <div className="empty-state compact-empty">
          <span className="empty-state-icon" aria-hidden="true"><CalendarDays /></span>
          <h3>No timeline events yet</h3>
          <p>Case activity will appear here as documents and hearings are added.</p>
        </div>
      ) : null}

      {!error && events.length > 0 ? (
        <ol className="case-timeline">
          {events.map((event, index) => {
            const Meta = TYPE_META[event.type] || TYPE_META.case_created;
            const Icon = Meta.icon;
            const isUpcomingHearing = event.type === "hearing" && event.upcoming;
            return (
              <li
                key={`${event.type}-${event.date}-${index}`}
                className={`timeline-event${isUpcomingHearing ? " is-upcoming" : ""}`}
              >
                <span className="timeline-event-marker" aria-hidden="true">
                  <Icon />
                </span>
                <div className="timeline-event-body">
                  <div className="timeline-event-head">
                    <strong>{event.title}</strong>
                    <span className="badge badge-document">
                      {ORIGIN_LABELS[event.origin] || event.origin}
                    </span>
                    {event.note ? <span className="badge badge-review">{event.note}</span> : null}
                    {isUpcomingHearing ? <span className="badge badge-ai">Upcoming</span> : null}
                  </div>
                  <p className="muted-small">
                    {formatEventDate(event.date)}
                    {event.court ? ` · ${event.court}` : ""}
                    {event.status ? ` · ${event.status.replaceAll("_", " ")}` : ""}
                    {event.documentName ? ` · ${event.documentName}` : ""}
                  </p>
                  {renderTarget(event)}
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
