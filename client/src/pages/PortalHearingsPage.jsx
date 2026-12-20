import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Gavel } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { listPortalHearings } from "../portalApi.js";
import StatusBadge from "../components/StatusBadge.jsx";

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function isUpcoming(hearing, todayStart) {
  const date = new Date(hearing.hearingDate);
  return hearing.status === "SCHEDULED" && !Number.isNaN(date.getTime()) && date >= todayStart;
}

function HearingItem({ hearing }) {
  return (
    <li className="portal-hearing">
      <span className="document-icon" aria-hidden="true">
        <Gavel />
      </span>
      <span className="portal-doc-main">
        <strong>{hearing.purpose || "Hearing"}</strong>
        <span className="muted-small">
          {formatDateTime(hearing.hearingDate)}
          {hearing.court ? ` · ${hearing.court}` : ""}
          {hearing.caseTitle ? ` · ${hearing.caseTitle}` : ""}
          {hearing.caseNumber ? ` (${hearing.caseNumber})` : ""}
        </span>
      </span>
      <StatusBadge status={hearing.status} />
      {hearing.caseId ? (
        <Link to={`/portal/cases/${hearing.caseId}`} className="btn btn-quiet btn-small">
          View case
        </Link>
      ) : null}
    </li>
  );
}

export default function PortalHearingsPage() {
  const [hearings, setHearings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await listPortalHearings();
      setHearings(result.data || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load your hearings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const [todayStart] = useState(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
  });
  const upcoming = hearings.filter((h) => isUpcoming(h, todayStart));
  const previous = hearings
    .filter((h) => !isUpcoming(h, todayStart))
    .sort((a, b) => new Date(b.hearingDate) - new Date(a.hearingDate));

  return (
    <main className="app-shell" id="main-content">
      <header className="app-header">
        <div>
          <p className="eyebrow">Client portal</p>
          <h1 className="page-title">Hearings</h1>
          <p className="page-subtitle">Court dates for your cases, shared by your lawyer.</p>
        </div>
      </header>

      {error ? (
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true">
            <AlertTriangle />
          </span>
          <div>
            <h2 className="section-title">Hearings unavailable</h2>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>
            Retry
          </button>
        </div>
      ) : null}

      {loading ? (
        <p className="muted-small" role="status">
          Loading your hearings…
        </p>
      ) : null}

      {!loading && !error && hearings.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            <Gavel />
          </span>
          <h2>No hearings yet</h2>
          <p>When your lawyer schedules a hearing for one of your cases, it will appear here.</p>
        </div>
      ) : null}

      {!loading && upcoming.length > 0 ? (
        <section className="panel" aria-label="Upcoming hearings">
          <div className="profile-heading">
            <div>
              <p className="eyebrow">Court calendar</p>
              <h2 className="section-title">Upcoming hearings</h2>
            </div>
          </div>
          <ul className="portal-hearing-list">
            {upcoming.map((hearing) => (
              <HearingItem key={hearing.id} hearing={hearing} />
            ))}
          </ul>
        </section>
      ) : null}

      {!loading && previous.length > 0 ? (
        <section className="panel" aria-label="Previous hearings">
          <div className="profile-heading">
            <div>
              <p className="eyebrow">Court calendar</p>
              <h2 className="section-title">Previous hearings</h2>
            </div>
          </div>
          <ul className="portal-hearing-list">
            {previous.map((hearing) => (
              <HearingItem key={hearing.id} hearing={hearing} />
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
