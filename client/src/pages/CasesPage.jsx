import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Briefcase, Plus } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { deleteCase, listCases } from "../casesApi.js";
import { listAllClients } from "../clientsApi.js";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import OperationNotice from "../components/OperationNotice.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import { TableSkeleton } from "../components/Skeletons.jsx";

const INITIAL_RESULT = { data: [], page: 1, pageSize: 20, total: 0, totalPages: 1 };

export default function CasesPage() {
  const [result, setResult] = useState(INITIAL_RESULT);
  const [clients, setClients] = useState([]);
  const [clientOptionsError, setClientOptionsError] = useState("");
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [clientId, setClientId] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [order, setOrder] = useState("desc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteNotice, setDeleteNotice] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    let active = true;
    listAllClients()
      .then((rows) => { if (active) setClients(rows); })
      .catch(() => {
        if (active) {
          setClients([]);
          setClientOptionsError("Client options could not be loaded. Case search and other filters remain available.");
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const data = await listCases({ page, pageSize: 20, q: query, status, clientId, sortBy, order });
      if (id === requestId.current) setResult(data);
    } catch (err) {
      if (id === requestId.current) {
        setError(err instanceof ApiError ? err.message : "Could not load cases.");
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [clientId, order, page, query, sortBy, status]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load, reloadKey]);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeletePending(true);
    setDeleteError("");
    try {
      await deleteCase(deleteTarget.id);
      setDeleteNotice(`${deleteTarget.title} was deleted.`);
      setDeleteTarget(null);
      if (result.data.length === 1 && page > 1) setPage((current) => current - 1);
      else setReloadKey((current) => current + 1);
    } catch (err) {
      setDeleteError(
        err instanceof ApiError && err.code === "CASE_HAS_DOCUMENTS"
          ? "This case still has documents. Remove them first."
          : "Could not delete the case. Please try again."
      );
    } finally {
      setDeletePending(false);
    }
  }

  const filtering = Boolean(query || status || clientId);

  return (
    <main className="app-shell" id="main-content">
      <header className="app-header">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1 className="page-title">Cases</h1>
          <p className="page-subtitle">Track case details, status, and client associations.</p>
        </div>
        <div className="header-actions">
          <Link to="/cases/new" className="btn btn-primary">
            <Plus aria-hidden="true" />
            Add case
          </Link>
        </div>
      </header>

      <OperationNotice message={deleteNotice} onDismiss={() => setDeleteNotice("")} />

      <section className="panel filter-panel" aria-label="Case filters">
        <div className="filters case-filters">
          <div className="field filter-search">
            <label htmlFor="case-search">Search</label>
            <input id="case-search" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Title, number, court, or party" />
          </div>
          <div className="field">
            <label htmlFor="case-status">Status</label>
            <select id="case-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              <option value="OPEN">Open</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="case-client">Client</label>
            <select id="case-client" value={clientId} onChange={(event) => { setClientId(event.target.value); setPage(1); }}>
              <option value="">All clients</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="case-sort">Sort by</label>
            <select id="case-sort" value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              <option value="createdAt">Created date</option>
              <option value="caseNumber">Case number</option>
              <option value="status">Status</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="case-order">Order</label>
            <select id="case-order" value={order} onChange={(event) => setOrder(event.target.value)}>
              <option value="desc">{sortBy === "createdAt" ? "Newest first" : "Descending"}</option>
              <option value="asc">{sortBy === "createdAt" ? "Oldest first" : "Ascending"}</option>
            </select>
          </div>
        </div>
      </section>

      {clientOptionsError ? (
        <div className="inline-alert inline-alert-warning" role="status">
          <AlertTriangle aria-hidden="true" />
          <p>{clientOptionsError}</p>
        </div>
      ) : null}

      {loading && result.data.length > 0 ? (
        <p className="inline-refresh" role="status">Updating cases…</p>
      ) : null}
      {loading && result.data.length === 0 ? (
        <section className="panel table-panel" aria-label="Loading cases">
          <TableSkeleton rows={3} columns={6} label="Loading cases" />
        </section>
      ) : null}
      {!loading && error ? (
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h2 className="section-title">Cases unavailable</h2>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>Retry</button>
        </div>
      ) : null}
      {!loading && !error && result.data.length === 0 ? (
        <div className="status-panel status-panel-empty">
          <span className="status-panel-icon" aria-hidden="true"><Briefcase /></span>
          <div>
            <h2 className="section-title">{filtering ? "No matching cases" : "No cases yet"}</h2>
            <p>{filtering ? "Try changing your search or filters." : "Create your first case to begin."}</p>
          </div>
          {filtering ? (
            <button type="button" className="btn btn-quiet" onClick={() => {
              setSearchInput("");
              setQuery("");
              setStatus("");
              setClientId("");
              setPage(1);
            }}>Clear filters</button>
          ) : (
            <Link to="/cases/new" className="btn btn-primary">
              <Plus aria-hidden="true" />
              Add case
            </Link>
          )}
        </div>
      ) : null}

      {!error && result.data.length > 0 ? (
        <>
          <div className={`table-wrap${loading ? " is-refreshing" : ""}`} aria-busy={loading}>
            <table className="data-table responsive-table">
              <caption className="sr-only">Your cases</caption>
              <thead><tr><th>Title</th><th>Case number</th><th>Client</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead>
              <tbody>
                {result.data.map((caseRecord) => (
                  <tr key={caseRecord.id}>
                    <td data-label="Title"><Link className="text-link" to={`/cases/${caseRecord.id}`}>{caseRecord.title}</Link></td>
                    <td data-label="Case number">{caseRecord.caseNumber}</td>
                    <td data-label="Client">{caseRecord.client.name}</td>
                    <td data-label="Status"><StatusBadge status={caseRecord.status} /></td>
                    <td data-label="Created">{new Date(caseRecord.createdAt).toLocaleDateString()}</td>
                    <td data-label="Actions">
                      <div className="row-actions">
                        <Link className="text-link" to={`/cases/${caseRecord.id}/edit`}>Edit</Link>
                        <button type="button" className="link-button danger-link" onClick={() => {
                          setDeleteError("");
                          setDeleteTarget(caseRecord);
                        }}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <span>Page {result.page} of {result.totalPages} · {result.total} {result.total === 1 ? "case" : "cases"}</span>
            <div className="row-actions">
              <button type="button" className="btn btn-quiet" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
              <button type="button" className="btn btn-quiet" disabled={page >= result.totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
            </div>
          </div>
        </>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete ${deleteTarget.title}?`}
          description={`This permanently deletes case ${deleteTarget.caseNumber}. Associated clients are not deleted.`}
          pending={deletePending}
          error={deleteError}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      ) : null}
    </main>
  );
}
