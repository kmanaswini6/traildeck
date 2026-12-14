import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  CalendarDays,
  Check,
  Copy,
  Mail,
  MailPlus,
  Pencil,
  Phone,
  Trash2,
  Users,
} from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { deleteClient, getClient, inviteClient } from "../clientsApi.js";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import OperationNotice from "../components/OperationNotice.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import { PageSkeleton } from "../components/Skeletons.jsx";

function initials(name) {
  return String(name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "TD";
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

export default function ClientProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [client, setClient] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [inviteResult, setInviteResult] = useState(null);
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotFound(false);
    try {
      const result = await getClient(id);
      setClient(result.client);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(err instanceof ApiError ? err.message : "Could not load the client.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function handleInvite() {
    setInviting(true);
    setInviteError("");
    setInviteCopied(false);
    try {
      const result = await inviteClient(id);
      setInviteResult(result);
    } catch (err) {
      if (err instanceof ApiError && err.code === "CLIENT_ALREADY_LINKED") {
        setInviteError("This client already has an active portal account.");
        await load();
      } else {
        setInviteError(
          err instanceof ApiError ? err.message : "Could not create the invitation."
        );
      }
    } finally {
      setInviting(false);
    }
  }

  async function copyInviteLink() {
    if (!inviteResult) return;
    const url = `${window.location.origin}${inviteResult.acceptPath}`;
    try {
      await navigator.clipboard.writeText(url);
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      setInviteCopied(false);
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteClient(id);
      navigate("/clients", { state: { notice: `${client.name} was deleted.` } });
    } catch (err) {
      setDeleteError(
        err instanceof ApiError && err.code === "CLIENT_HAS_CASES"
          ? "This client still has cases. Remove or reassign them first."
          : "Could not delete the client. Please try again."
      );
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <main className="app-shell" id="main-content">
        <PageSkeleton label="Loading client" />
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="app-shell" id="main-content">
        <div className="status-panel status-panel-empty">
          <span className="status-panel-icon" aria-hidden="true"><Users /></span>
          <div>
            <h1 className="page-title">Client not found</h1>
            <p>The client may have been deleted or belongs to another lawyer.</p>
          </div>
          <Link to="/clients" className="btn btn-quiet">
            <ArrowLeft aria-hidden="true" />
            Back to clients
          </Link>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="app-shell" id="main-content">
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h1 className="page-title">Client unavailable</h1>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={load}>Retry</button>
        </div>
      </main>
    );
  }

  return (
    <main className="app-shell" id="main-content">
      <nav className="back-row" aria-label="Breadcrumb">
        <Link to="/clients" className="back-link">
          <ArrowLeft aria-hidden="true" />
          All clients
        </Link>
      </nav>

      <header className="app-header">
        <div>
          <p className="eyebrow">Client profile</p>
          <h1 className="page-title">{client.name}</h1>
          <p className="page-subtitle">Contact details and associated case history.</p>
        </div>
        <div className="header-actions">
          <Link to={`/clients/${id}/edit`} className="btn btn-quiet">
            <Pencil aria-hidden="true" />
            Edit
          </Link>
          <button type="button" className="btn btn-danger-quiet" onClick={() => setConfirming(true)}>
            <Trash2 aria-hidden="true" />
            Delete
          </button>
        </div>
      </header>

      <OperationNotice />

      <div className="profile-layout">
        <section className="panel client-overview" aria-label="Client details">
          <div className="client-identity">
            <span className="avatar avatar-large" aria-hidden="true">
              {initials(client.name)}
            </span>
            <div>
              <p className="eyebrow">Client record</p>
              <h2 className="section-title">Contact details</h2>
              <p className="muted-small">Added {formatDate(client.createdAt)}</p>
            </div>
          </div>

          <dl className="contact-list">
            <div className="contact-row">
              <dt><Mail aria-hidden="true" /> Email</dt>
              <dd>
                {client.email ? (
                  <a className="text-link" href={`mailto:${client.email}`}>{client.email}</a>
                ) : <span className="muted-small">Not provided</span>}
              </dd>
            </div>
            <div className="contact-row">
              <dt><Phone aria-hidden="true" /> Phone</dt>
              <dd>
                {client.phone ? (
                  <a className="text-link" href={`tel:${client.phone}`}>{client.phone}</a>
                ) : <span className="muted-small">Not provided</span>}
              </dd>
            </div>
            <div className="contact-row">
              <dt><CalendarDays aria-hidden="true" /> Added</dt>
              <dd>{formatDate(client.createdAt)}</dd>
            </div>
            <div className="contact-row">
              <dt><CalendarDays aria-hidden="true" /> Updated</dt>
              <dd>{formatDate(client.updatedAt)}</dd>
            </div>
          </dl>
        </section>

        <section className="panel case-history" aria-label="Case history">
          <div className="profile-heading">
            <div>
              <p className="eyebrow">Matters</p>
              <h2 className="section-title">Case history</h2>
            </div>
            <span className="count-badge">
              {client.cases.length} {client.cases.length === 1 ? "case" : "cases"}
            </span>
          </div>

          {client.cases.length === 0 ? (
            <div className="empty-state compact-empty">
              <span className="empty-state-icon" aria-hidden="true"><Briefcase /></span>
              <h3>No cases yet</h3>
              <p>This client is not associated with any matters.</p>
              <Link to={`/cases/new?clientId=${encodeURIComponent(id)}`} className="btn btn-quiet">Create a case</Link>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table responsive-table">
                <caption className="sr-only">Cases for {client.name}</caption>
                <thead><tr><th>Title</th><th>Case number</th><th>Status</th><th>Created</th></tr></thead>
                <tbody>
                  {client.cases.map((caseRecord) => (
                    <tr key={caseRecord.id}>
                      <td data-label="Title"><Link className="text-link" to={`/cases/${caseRecord.id}`}>{caseRecord.title}</Link></td>
                      <td data-label="Case number">{caseRecord.caseNumber}</td>
                      <td data-label="Status"><StatusBadge status={caseRecord.status} /></td>
                      <td data-label="Created">{formatDate(caseRecord.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="panel portal-invite-panel" aria-label="Client portal invitation">
        <div className="profile-heading">
          <div>
            <p className="eyebrow">Client portal</p>
            <h2 className="section-title">Portal access</h2>
            <p className="muted-small">
              {client.portalActive
                ? "This client has activated their portal account and can sign in to view shared items."
                : inviteResult
                  ? "Invitation created. Send the link below to the client — it can only be used once."
                  : "Invite this client to view their cases, upcoming hearings, and documents you explicitly share."}
            </p>
          </div>
          <span className="badge badge-document">
            {client.portalActive ? "Portal active" : inviteResult ? "Invited" : "Not invited"}
          </span>
        </div>

        {inviteError ? (
          <div className="inline-alert inline-alert-error" role="alert">
            <AlertTriangle aria-hidden="true" />
            <p>{inviteError}</p>
          </div>
        ) : null}

        {inviteResult ? (
          <div className="invite-result">
            <label htmlFor="invite-link">Invitation link (shown once)</label>
            <div className="invite-link-row">
              <input
                id="invite-link"
                type="text"
                readOnly
                value={`${window.location.origin}${inviteResult.acceptPath}`}
              />
              <button type="button" className="btn btn-primary btn-small" onClick={copyInviteLink}>
                {inviteCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {inviteCopied ? "Copied" : "Copy link"}
              </button>
            </div>
            <p className="muted-small">
              Expires {formatDate(inviteResult.expiresAt)}. Creating a new invitation
              revokes this link.
            </p>
          </div>
        ) : null}

        {!client.portalActive ? (
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={inviting || !client.email}
              onClick={handleInvite}
            >
              <MailPlus aria-hidden="true" />
              {inviting ? "Creating invitation…" : inviteResult ? "Create new invitation link" : "Invite to Portal"}
            </button>
            {!client.email ? (
              <span className="muted-small">Add an email address to this client first.</span>
            ) : null}
          </div>
        ) : null}
      </section>

      {confirming ? (
        <ConfirmDialog
          title={`Delete ${client.name}?`}
          description="This permanently deletes the client profile. Clients with cases cannot be deleted."
          pending={deleting}
          error={deleteError}
          onCancel={() => setConfirming(false)}
          onConfirm={confirmDelete}
        />
      ) : null}
    </main>
  );
}
