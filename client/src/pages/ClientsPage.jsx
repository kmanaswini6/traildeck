import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Plus, Users } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { deleteClient, listClients } from "../clientsApi.js";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import OperationNotice from "../components/OperationNotice.jsx";
import { TableSkeleton } from "../components/Skeletons.jsx";

const INITIAL_RESULT = { data: [], page: 1, pageSize: 20, total: 0, totalPages: 1 };

export default function ClientsPage() {
  const [result, setResult] = useState(INITIAL_RESULT);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [hasCases, setHasCases] = useState("");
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
      const data = await listClients({
        page,
        pageSize: 20,
        q: query,
        hasCases,
        sortBy,
        order,
      });
      if (id === requestId.current) setResult(data);
    } catch (err) {
      if (id === requestId.current) {
        setError(err instanceof ApiError ? err.message : "Could not load clients.");
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [hasCases, order, page, query, sortBy]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load, reloadKey]);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeletePending(true);
    setDeleteError("");
    try {
      await deleteClient(deleteTarget.id);
      setDeleteNotice(`${deleteTarget.name} was deleted.`);
      setDeleteTarget(null);
      if (result.data.length === 1 && page > 1) setPage((current) => current - 1);
      else setReloadKey((current) => current + 1);
    } catch (err) {
      setDeleteError(
        err instanceof ApiError && err.code === "CLIENT_HAS_CASES"
          ? "This client still has cases. Remove or reassign them first."
          : "Could not delete the client. Please try again."
      );
    } finally {
      setDeletePending(false);
    }
  }

  const filtering = Boolean(query || hasCases);

  return (
    <main className="app-shell" id="main-content">
      <header className="app-header">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1 className="page-title">Clients</h1>
          <p className="page-subtitle">Manage client profiles and their case history.</p>
        </div>
        <div className="header-actions">
          <Link to="/clients/new" className="btn btn-primary">
            <Plus aria-hidden="true" />
            Add client
          </Link>
        </div>
      </header>

      <OperationNotice message={deleteNotice} onDismiss={() => setDeleteNotice("")} />

      <section className="panel filter-panel" aria-label="Client filters">
        <div className="filters">
          <div className="field filter-search">
            <label htmlFor="client-search">Search</label>
            <input
              id="client-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Name, email, or phone"
            />
          </div>
          <div className="field">
            <label htmlFor="client-filter">Cases</label>
            <select id="client-filter" value={hasCases} onChange={(event) => {
              setHasCases(event.target.value);
              setPage(1);
            }}>
              <option value="">All clients</option>
              <option value="true">With cases</option>
              <option value="false">Without cases</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="client-sort">Sort by</label>
            <select id="client-sort" value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              <option value="createdAt">Created date</option>
              <option value="updatedAt">Updated date</option>
              <option value="name">Name</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="client-order">Order</label>
            <select id="client-order" value={order} onChange={(event) => setOrder(event.target.value)}>
              <option value="desc">{sortBy === "name" ? "Z–A" : "Newest first"}</option>
              <option value="asc">{sortBy === "name" ? "A–Z" : "Oldest first"}</option>
            </select>
          </div>
        </div>
      </section>

      {loading && result.data.length > 0 ? (
        <p className="inline-refresh" role="status">Updating clients…</p>
      ) : null}
      {loading && result.data.length === 0 ? (
        <section className="panel table-panel" aria-label="Loading clients">
          <TableSkeleton rows={3} columns={4} label="Loading clients" />
        </section>
      ) : null}

      {!loading && error ? (
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h2 className="section-title">Clients unavailable</h2>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>Retry</button>
        </div>
      ) : null}

      {!loading && !error && result.data.length === 0 ? (
        <div className="status-panel status-panel-empty">
          <span className="status-panel-icon" aria-hidden="true"><Users /></span>
          <div>
            <h2 className="section-title">{filtering ? "No matching clients" : "No clients yet"}</h2>
            <p>{filtering ? "Try changing your search or filters." : "Add your first client to begin."}</p>
          </div>
          {filtering ? (
            <button type="button" className="btn btn-quiet" onClick={() => {
              setSearchInput("");
              setQuery("");
              setHasCases("");
              setPage(1);
            }}>Clear filters</button>
          ) : (
            <Link to="/clients/new" className="btn btn-primary">
              <Plus aria-hidden="true" />
              Add client
            </Link>
          )}
        </div>
      ) : null}

      {!error && result.data.length > 0 ? (
        <>
          <div className={`table-wrap${loading ? " is-refreshing" : ""}`} aria-busy={loading}>
            <table className="data-table responsive-table">
              <caption className="sr-only">Your clients</caption>
              <thead>
                <tr><th>Name</th><th>Email</th><th>Phone</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {result.data.map((client) => (
                  <tr key={client.id}>
                    <td data-label="Name"><Link className="text-link" to={`/clients/${client.id}`}>{client.name}</Link></td>
                    <td data-label="Email">{client.email || "—"}</td>
                    <td data-label="Phone">{client.phone || "—"}</td>
                    <td data-label="Actions">
                      <div className="row-actions">
                        <Link className="text-link" to={`/clients/${client.id}/edit`}>Edit</Link>
                        <button type="button" className="link-button danger-link" onClick={() => {
                          setDeleteError("");
                          setDeleteTarget(client);
                        }}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <span>Page {result.page} of {result.totalPages} · {result.total} {result.total === 1 ? "client" : "clients"}</span>
            <div className="row-actions">
              <button type="button" className="btn btn-quiet" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
              <button type="button" className="btn btn-quiet" disabled={page >= result.totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
            </div>
          </div>
        </>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete ${deleteTarget.name}?`}
          description="This permanently deletes the client profile. Clients with cases cannot be deleted."
          pending={deletePending}
          error={deleteError}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      ) : null}
    </main>
  );
}
