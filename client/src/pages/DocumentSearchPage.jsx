import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  FileSearch,
  FileText,
  Search,
  X,
} from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { listCases } from "../casesApi.js";
import { searchDocuments, semanticSearchDocuments } from "../documentsApi.js";
import StatusBadge from "../components/StatusBadge.jsx";

const SEARCH_DEBOUNCE_MS = 350;
const PAGE_SIZE_OPTIONS = [10, 20, 50];
const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "PENDING", label: "Pending" },
  { value: "PROCESSING", label: "Processing" },
  { value: "COMPLETED", label: "Completed" },
  { value: "FAILED", label: "Failed" },
];
const TYPE_OPTIONS = [
  { value: "", label: "All types" },
  { value: "pdf", label: "PDF" },
  { value: "doc", label: "DOC" },
  { value: "docx", label: "DOCX" },
  { value: "txt", label: "TXT" },
  { value: "jpg", label: "JPG" },
  { value: "jpeg", label: "JPEG" },
  { value: "png", label: "PNG" },
];

function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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

function fileTypeLabel(document) {
  const extension = String(document.originalName || "")
    .toLowerCase()
    .split(".")
    .pop();
  if (TYPE_OPTIONS.some((option) => option.value === extension)) {
    return extension.toUpperCase();
  }
  const subtype = String(document.mimeType || "").split("/").pop();
  return subtype ? subtype.toUpperCase() : "FILE";
}

function matchLabel(matchField) {
  if (matchField === "name") return "Matched in filename";
  if (matchField === "summary") return "Matched in AI summary";
  if (matchField === "text") return "Matched in extracted text";
  return "Browse result";
}

function errorMessage(err) {
  if (err instanceof ApiError) return err.message;
  return "Could not search documents. Please try again.";
}

export default function DocumentSearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q") || "";
  const statusFilter = searchParams.get("status") || "";
  const typeFilter = searchParams.get("type") || "";
  const caseFilter = searchParams.get("caseId") || "";
  const mode = searchParams.get("mode") === "semantic" ? "semantic" : "keyword";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
  const requestedPageSize = Number.parseInt(searchParams.get("pageSize") || "20", 10);
  const pageSize = PAGE_SIZE_OPTIONS.includes(requestedPageSize) ? requestedPageSize : 20;

  const [results, setResults] = useState([]);
  const [meta, setMeta] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cases, setCases] = useState([]);
  const [casesError, setCasesError] = useState("");

  const requestRef = useRef(0);

  useEffect(() => {
    let active = true;
    listCases({ pageSize: 100 })
      .then((result) => {
        if (active) setCases(result.data || []);
      })
      .catch(() => {
        // A case-filter failure must not block document search.
        if (active) {
          setCases([]);
          setCasesError("Case options could not be loaded. You can still search all documents.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const loadResults = useCallback(async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    // Semantic search needs a question-like query; browsing without one is
    // the keyword mode's job.
    if (mode === "semantic" && !query.trim()) {
      setResults([]);
      setMeta({ page, pageSize, total: 0, totalPages: 0 });
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result =
        mode === "semantic"
          ? await semanticSearchDocuments({ q: query.trim(), page, limit: pageSize })
          : await searchDocuments({
              q: query.trim(),
              status: statusFilter || undefined,
              type: typeFilter || undefined,
              caseId: caseFilter || undefined,
              page,
              pageSize,
            });
      if (requestRef.current !== requestId) return;
      setResults(result.data || []);
      setMeta({
        page: result.page || page,
        pageSize: result.pageSize || pageSize,
        total: result.total || 0,
        totalPages: result.totalPages || 0,
      });
    } catch (err) {
      if (requestRef.current !== requestId) return;
      setResults([]);
      setMeta({ page, pageSize, total: 0, totalPages: 0 });
      setError(errorMessage(err));
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, [query, statusFilter, typeFilter, caseFilter, page, pageSize, mode]);

  useEffect(() => {
    const timer = setTimeout(loadResults, query ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [loadResults, query]);

  const hasFilters = Boolean(query || statusFilter || typeFilter || caseFilter);

  function updateSearch(updates, { resetPage = true } = {}) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(updates)) {
        if (value === "" || value == null || (key === "page" && Number(value) === 1)) {
          next.delete(key);
        } else {
          next.set(key, String(value));
        }
      }
      if (resetPage && !Object.hasOwn(updates, "page")) next.delete("page");
      return next;
    }, { replace: true });
  }

  function clearFilters() {
    setSearchParams(new URLSearchParams(), { replace: true });
  }

  const resultSummary = loading
    ? results.length > 0 ? "Updating results…" : "Searching…"
    : mode === "semantic"
      ? `${meta.total} relevant ${meta.total === 1 ? "chunk" : "chunks"}`
      : `${meta.total} ${meta.total === 1 ? "document" : "documents"}`;

  return (
    <main className="app-shell" id="main-content">
      <header className="app-header">
        <div>
          <p className="eyebrow">Document intelligence</p>
          <h1 className="page-title">Search documents</h1>
          <p className="page-subtitle">
            {mode === "semantic"
              ? "Find passages by meaning across the indexed documents in your cases."
              : "Search filenames, extracted text, and AI summaries across your cases."}
          </p>
          <div className="search-mode-toggle" role="group" aria-label="Search mode">
            <button
              type="button"
              className={mode === "keyword" ? "btn btn-primary btn-small" : "btn btn-quiet btn-small"}
              aria-pressed={mode === "keyword"}
              onClick={() => updateSearch({ mode: "" })}
            >
              Keyword
            </button>
            <button
              type="button"
              className={mode === "semantic" ? "btn btn-primary btn-small" : "btn btn-quiet btn-small"}
              aria-pressed={mode === "semantic"}
              onClick={() => updateSearch({ mode: "semantic" })}
            >
              Semantic
            </button>
          </div>
        </div>
      </header>

      <section className="panel filter-panel" aria-label="Document search filters">
        <form
          className="search-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (page !== 1) updateSearch({ page: 1 }, { resetPage: false });
            else loadResults();
          }}
        >
          <div className="field search-query">
            <label htmlFor="document-search">Search</label>
            <div className="search-input-wrap">
              <Search aria-hidden="true" />
              <input
                id="document-search"
                type="search"
                value={query}
                maxLength={200}
                placeholder="Search filenames, text, or summaries"
                onChange={(event) => updateSearch({ q: event.target.value })}
              />
            </div>
          </div>

          {mode === "keyword" ? (
          <>
          <div className="field">
            <label htmlFor="filter-case">Case</label>
            <select
              id="filter-case"
              value={caseFilter}
              onChange={(event) => updateSearch({ caseId: event.target.value })}
            >
              <option value="">All cases</option>
              {cases.map((caseRecord) => (
                <option key={caseRecord.id} value={caseRecord.id}>
                  {caseRecord.caseNumber} — {caseRecord.title}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-status">Status</label>
            <select
              id="filter-status"
              value={statusFilter}
              onChange={(event) => updateSearch({ status: event.target.value })}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-type">Type</label>
            <select
              id="filter-type"
              value={typeFilter}
              onChange={(event) => updateSearch({ type: event.target.value })}
            >
              {TYPE_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          </>
          ) : null}

          <div className="search-actions">
            <button type="submit" className="btn btn-primary" disabled={loading}>
              <Search aria-hidden="true" />
              Search
            </button>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={clearFilters}
              disabled={!hasFilters}
            >
              <X aria-hidden="true" />
              Clear filters
            </button>
          </div>
        </form>
      </section>

      {casesError ? (
        <div className="inline-alert inline-alert-warning" role="status">
          <AlertTriangle aria-hidden="true" />
          <p>{casesError}</p>
        </div>
      ) : null}

      <section className="panel results-panel" aria-label="Search results" aria-busy={loading}>
        <div className="profile-heading">
          <div>
            <p className="eyebrow">Search library</p>
            <h2 className="section-title">Document results</h2>
          </div>
          <span className="muted-small" aria-live="polite">{resultSummary}</span>
        </div>

        {loading && results.length === 0 ? (
          <div className="search-results-skeleton" role="status" aria-live="polite">
            <span className="sr-only">Searching documents</span>
            {[0, 1].map((item) => (
              <div className="search-result-skeleton-card" key={item} aria-hidden="true">
                <span className="skeleton skeleton-line skeleton-line-strong" />
                <span className="skeleton skeleton-line skeleton-line-short" />
                <span className="skeleton skeleton-line" />
              </div>
            ))}
          </div>
        ) : null}

        {error ? (
          <div className="status-panel status-panel-error" role="alert">
            <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
            <div>
              <h3 className="section-title">Search unavailable</h3>
              <p>{error}</p>
            </div>
            <button type="button" className="btn btn-quiet" onClick={loadResults}>
              Retry
            </button>
          </div>
        ) : null}

        {!loading && !error && results.length === 0 ? (
          <div className="empty-state compact-empty search-empty">
            <span className="empty-state-icon" aria-hidden="true"><FileSearch /></span>
            <h3>
              {mode === "semantic" && !query.trim()
                ? "Describe what you are looking for"
                : hasFilters
                  ? "No matching documents"
                  : "No documents yet"}
            </h3>
            <p>
              {mode === "semantic" && !query.trim()
                ? "Type a question or description to search by meaning across your indexed documents."
                : hasFilters
                  ? "Try a different search term or remove a filter."
                  : "Upload a document from a case to see it here."}
            </p>
            {hasFilters ? (
              <button type="button" className="btn btn-quiet" onClick={clearFilters}>
                Clear filters
              </button>
            ) : (
              <Link to="/cases" className="btn btn-quiet">Open cases</Link>
            )}
          </div>
        ) : null}

        {mode === "semantic" && !error && results.length > 0 ? (
          <ul className={`search-results${loading ? " is-refreshing" : ""}`}>
            {results.map((result) => (
              <li key={result.chunkId} className="search-result">
                <div className="search-result-header">
                  <div className="result-identity">
                    <span className="document-icon" aria-hidden="true"><FileText /></span>
                    <div>
                      <h3 className="search-result-title">
                        <Link
                          className="text-link"
                          to={`/cases/${result.caseId}#document-${result.documentId}`}
                        >
                          {result.documentName}
                        </Link>
                      </h3>
                      <p className="result-case">
                        {result.caseNumber ? `${result.caseNumber} — ` : ""}
                        <Link className="text-link" to={`/cases/${result.caseId}`}>
                          {result.caseTitle || "Case"}
                        </Link>
                      </p>
                    </div>
                  </div>
                  <span className="badge badge-document">
                    {Math.round(result.similarity * 100)}% match
                  </span>
                </div>
                <div className="result-excerpt">
                  <span className="excerpt-label">
                    Relevant passage{result.page ? ` · page ${result.page}` : ""}
                  </span>
                  <p>{result.snippet}</p>
                </div>
                <div className="result-actions">
                  <Link className="source-link" to={`/cases/${result.caseId}`}>
                    Open case
                  </Link>
                  <Link
                    className="btn btn-quiet btn-small"
                    to={`/cases/${result.caseId}#document-${result.documentId}`}
                  >
                    View document
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {mode === "keyword" && !error && results.length > 0 ? (
          <ul className={`search-results${loading ? " is-refreshing" : ""}`}>
            {results.map((document) => (
              <li key={document.id} className="search-result">
                <div className="search-result-header">
                  <div className="result-identity">
                    <span className="document-icon" aria-hidden="true"><FileText /></span>
                    <div>
                      <h3 className="search-result-title">
                        <Link
                          className="text-link"
                          to={`/cases/${document.caseId}#document-${document.id}`}
                        >
                          {document.originalName}
                        </Link>
                      </h3>
                      <p className="result-case">
                        {document.caseNumber ? `${document.caseNumber} — ` : ""}
                        {document.caseTitle || "Case"}
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={document.status} />
                </div>

                <div className="result-meta">
                  <span>{fileTypeLabel(document)}</span>
                  <span>{formatSize(document.size)}</span>
                  <span>Added {formatDate(document.createdAt)}</span>
                  <span className="result-match">
                    <Search aria-hidden="true" />
                    {matchLabel(document.matchField)}
                  </span>
                </div>

                {document.excerpt ? (
                  <div className="result-excerpt">
                    <span className="excerpt-label">Matched excerpt</span>
                    <p>{document.excerpt}</p>
                  </div>
                ) : (
                  <p className="empty-note">No text excerpt available.</p>
                )}

                <div className="result-actions">
                  <Link className="source-link" to={`/cases/${document.caseId}`}>
                    Open case
                  </Link>
                  <Link
                    className="btn btn-quiet btn-small"
                    to={`/cases/${document.caseId}#document-${document.id}`}
                  >
                    View document
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {!loading && !error && meta.total > 0 ? (
          <div className="pagination search-pagination">
            <label className="page-size">
              <span>Per page</span>
              <select
                value={pageSize}
                onChange={(event) => updateSearch({ pageSize: Number(event.target.value) })}
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </label>
            <span>
              Page {meta.page} of {Math.max(meta.totalPages, 1)}
            </span>
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => updateSearch({ page: Math.max(1, meta.page - 1) }, { resetPage: false })}
                disabled={meta.page <= 1}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => updateSearch({ page: meta.page + 1 }, { resetPage: false })}
                disabled={meta.page >= meta.totalPages}
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}
