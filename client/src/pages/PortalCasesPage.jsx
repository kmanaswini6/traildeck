import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Briefcase } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { listPortalCases } from "../portalApi.js";

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function PortalCasesPage() {
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await listPortalCases();
      setCases(result.data || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load your cases.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  return (
    <main className="app-shell" id="main-content">
      <header className="app-header">
        <div>
          <p className="eyebrow">Client portal</p>
          <h1 className="page-title">My cases</h1>
          <p className="page-subtitle">All cases associated with your account.</p>
        </div>
      </header>

      {error ? (
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h2 className="section-title">Cases unavailable</h2>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>Retry</button>
        </div>
      ) : null}

      {loading ? (
        <p className="muted-small" role="status">Loading your cases…</p>
      ) : null}

      {!loading && !error && cases.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true"><Briefcase /></span>
          <h2>No cases yet</h2>
          <p>
            Your lawyer has not added a case for you yet. New cases will appear
            here automatically.
          </p>
        </div>
      ) : null}

      {!loading && cases.length > 0 ? (
        <ul className="portal-case-list">
          {cases.map((caseRecord) => (
            <li key={caseRecord.id}>
              <Link to={`/portal/cases/${caseRecord.id}`} className="portal-case-card">
                <span className="recent-case-main">
                  <span className="recent-case-title">{caseRecord.title}</span>
                  <span className="recent-case-meta">
                    {caseRecord.caseNumber}
                    {caseRecord.court ? ` · ${caseRecord.court}` : ""}
                    {caseRecord.lawyer?.name ? ` · Advocate ${caseRecord.lawyer.name}` : ""}
                    {` · Updated ${formatDate(caseRecord.updatedAt)}`}
                  </span>
                </span>
                <span className="badge">{caseRecord.status.replaceAll("_", " ")}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </main>
  );
}
