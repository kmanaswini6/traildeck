import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardList, EyeOff } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { dismissMissingDocument, getMissingDocuments, undismissMissingDocument } from "../casesApi.js";

export const POTENTIALLY_MISSING_LABEL =
  "Potentially missing document based on configured expectations.";

export default function MissingDocumentsSection({ caseId, refreshKey = 0 }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyCategory, setBusyCategory] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await getMissingDocuments(caseId);
      setData(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load document expectations.");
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

  async function toggleDismiss(entry) {
    setBusyCategory(entry.category);
    setError("");
    try {
      if (entry.dismissed) {
        await undismissMissingDocument(caseId, entry.category);
        setNotice(`"${entry.label}" is shown as potentially missing again.`);
      } else {
        await dismissMissingDocument(caseId, entry.category);
        setNotice(`"${entry.label}" acknowledged — it will no longer be flagged for this case.`);
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the acknowledgement.");
    } finally {
      setBusyCategory("");
    }
  }

  return (
    <section className="panel missing-docs-panel" aria-label="Potentially missing documents">
      <div className="profile-heading">
        <div>
          <p className="eyebrow">Document completeness</p>
          <h2 className="section-title">Expected documents</h2>
          <p className="muted-small">
            {POTENTIALLY_MISSING_LABEL} This is an organizational aid based on this
            workspace&apos;s configured expectations — not a legal requirement.
          </p>
        </div>
        <span className="badge badge-document">
          <ClipboardList aria-hidden="true" />
          Configured expectations
        </span>
      </div>

      {notice ? (
        <div className="inline-alert inline-alert-success" role="status">
          <p>{notice}</p>
        </div>
      ) : null}

      {error ? (
        <div className="inline-alert inline-alert-error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className="btn btn-quiet btn-small" onClick={load}>
            Retry
          </button>
        </div>
      ) : null}

      {loading && !data ? (
        <p className="muted-small" role="status">Loading expectations…</p>
      ) : null}

      {data ? (
        <ul className="missing-docs-list">
          {data.expected.map((entry) => (
            <li key={entry.category} className="missing-doc-item">
              <span className="missing-doc-main">
                {entry.present ? (
                  <CheckCircle2 aria-hidden="true" className="missing-doc-icon-present" />
                ) : (
                  <AlertTriangle aria-hidden="true" className="missing-doc-icon-missing" />
                )}
                <span>
                  <strong>{entry.label}</strong>
                  {entry.present ? (
                    <span className="muted-small"> — uploaded: {entry.documentNames.join(", ")}</span>
                  ) : entry.dismissed ? (
                    <span className="muted-small"> — acknowledged, not flagged</span>
                  ) : (
                    <span className="muted-small"> — {POTENTIALLY_MISSING_LABEL}</span>
                  )}
                </span>
              </span>
              {!entry.present ? (
                <button
                  type="button"
                  className="btn btn-quiet btn-small"
                  disabled={busyCategory === entry.category}
                  onClick={() => toggleDismiss(entry)}
                >
                  <EyeOff aria-hidden="true" />
                  {busyCategory === entry.category
                    ? "Saving…"
                    : entry.dismissed
                      ? "Undo acknowledgement"
                      : "Acknowledge"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
