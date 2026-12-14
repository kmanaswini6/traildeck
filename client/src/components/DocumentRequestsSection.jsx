import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, Download, FileText, Inbox, Pencil, RotateCcw, X } from "./icons.jsx";
import { ApiError } from "../api.js";
import {
  acceptDocumentRequest,
  cancelDocumentRequest,
  createDocumentRequest,
  getRequestSubmissionDownloadUrl,
  listDocumentRequests,
  rejectDocumentRequest,
  requestReplacement,
  updateDocumentRequest,
} from "../casesApi.js";
import ConfirmDialog from "./ConfirmDialog.jsx";

function formatDate(value) {
  if (!value) return "No due date";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const EMPTY_FORM = { title: "", description: "", dueDate: "", priority: "MEDIUM" };

export default function DocumentRequestsSection({ caseId, onChanged }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [rejectingId, setRejectingId] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [busyId, setBusyId] = useState("");
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await listDocumentRequests(caseId);
      setRequests(result.data || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load document requests.");
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function toPayload(values) {
    return {
      title: values.title.trim(),
      description: values.description.trim() || null,
      dueDate: values.dueDate || null,
      priority: values.priority,
    };
  }

  async function handleCreate(event) {
    event.preventDefault();
    setCreating(true);
    setError("");
    try {
      await createDocumentRequest(caseId, toPayload(form));
      setForm(EMPTY_FORM);
      setNotice("Document request sent to your client.");
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the request.");
    } finally {
      setCreating(false);
    }
  }

  async function handleUpdate(event) {
    event.preventDefault();
    setBusyId(editingId);
    setError("");
    try {
      await updateDocumentRequest(caseId, editingId, toPayload(editForm));
      setEditingId("");
      setNotice("Request updated.");
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the request.");
    } finally {
      setBusyId("");
    }
  }

  async function runAction(requestId, action, successMessage) {
    setBusyId(requestId);
    setError("");
    try {
      await action();
      setNotice(successMessage);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Action failed. Please try again.");
    } finally {
      setBusyId("");
    }
  }

  async function confirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    setCancelError("");
    try {
      await cancelDocumentRequest(caseId, cancelTarget.id);
      setCancelTarget(null);
      setNotice("Request cancelled. Your client can no longer upload against it.");
      await load();
      onChanged?.();
    } catch (err) {
      setCancelError(err instanceof ApiError ? err.message : "Could not cancel the request.");
    } finally {
      setCancelling(false);
    }
  }

  async function handleDownload(requestId, submission) {
    setBusyId(submission.id);
    setError("");
    try {
      const { downloadUrl } = await getRequestSubmissionDownloadUrl(caseId, requestId, submission.id);
      const link = window.document.createElement("a");
      link.href = downloadUrl;
      link.download = submission.originalName || "document";
      link.target = "_blank";
      link.rel = "noopener";
      window.document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "This file could not be downloaded.");
    } finally {
      setBusyId("");
    }
  }

  const formFields = (values, setValues, label) => {
    const set = (field) => (e) => setValues({ ...values, [field]: e.target.value });
    return (
      <>
        <div className="field">
          <label htmlFor={`docreq-title-${label}`}>Document needed</label>
          <input id={`docreq-title-${label}`} required maxLength={200} value={values.title} onChange={set("title")} placeholder="e.g. Passport copy" />
        </div>
        <div className="field">
          <label htmlFor={`docreq-due-${label}`}>Due date (optional)</label>
          <input id={`docreq-due-${label}`} type="date" value={values.dueDate} onChange={set("dueDate")} />
        </div>
        <div className="field">
          <label htmlFor={`docreq-priority-${label}`}>Priority</label>
          <select id={`docreq-priority-${label}`} value={values.priority} onChange={set("priority")}>
            {["LOW", "MEDIUM", "HIGH", "URGENT"].map((p) => (
              <option key={p} value={p}>{p.charAt(0) + p.slice(1).toLowerCase()}</option>
            ))}
          </select>
        </div>
        <div className="field docreq-form-wide">
          <label htmlFor={`docreq-desc-${label}`}>Instructions for your client</label>
          <textarea id={`docreq-desc-${label}`} rows={2} maxLength={2000} value={values.description} onChange={set("description")} placeholder="What exactly should they upload?" />
        </div>
      </>
    );
  };

  return (
    <section className="panel docreq-panel" aria-label="Client document requests">
      <div className="profile-heading">
        <div>
          <p className="eyebrow">Client paperwork</p>
          <h2 className="section-title">Requested documents</h2>
          <p className="muted-small">
            Uploads stay quarantined until you review them. Accepting a submission adds it
            to this case as a private document — sharing it back to the client portal is
            your separate choice.
          </p>
        </div>
        <span className="badge badge-document">
          <Inbox aria-hidden="true" />
          {requests.filter((r) => r.status === "REQUESTED" || r.status === "UPLOADED").length} outstanding
        </span>
      </div>

      {notice ? <div className="inline-alert inline-alert-success" role="status"><p>{notice}</p></div> : null}
      {error ? (
        <div className="inline-alert inline-alert-error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      <h3 className="detail-heading">New request</h3>
      <form className="docreq-form" onSubmit={handleCreate}>
        {formFields(form, setForm, "new")}
        <div className="row-actions docreq-form-wide">
          <button type="submit" className="btn btn-primary btn-small" disabled={creating}>
            {creating ? "Sending…" : "Send request"}
          </button>
        </div>
      </form>

      {loading ? (
        <p className="muted-small" role="status">Loading requests…</p>
      ) : requests.length === 0 ? (
        <div className="empty-state compact-empty">
          <span className="empty-state-icon" aria-hidden="true"><Inbox /></span>
          <h3>No document requests yet</h3>
          <p>Ask your client for a document above and track it here from request to acceptance.</p>
        </div>
      ) : (
        <ul className="docreq-list">
          {requests.map((docRequest) => {
            const isEditing = editingId === docRequest.id;
            const isRejecting = rejectingId === docRequest.id;
            const hasPending = docRequest.submissions?.some((s) => s.status === "PENDING_REVIEW");
            return (
              <li key={docRequest.id} className="docreq-item">
                {isEditing ? (
                  <form className="docreq-form" onSubmit={handleUpdate}>
                    {formFields(editForm, setEditForm, "edit")}
                    <div className="row-actions docreq-form-wide">
                      <button type="submit" className="btn btn-primary btn-small" disabled={busyId === docRequest.id}>Save request</button>
                      <button type="button" className="btn btn-quiet btn-small" onClick={() => setEditingId("")}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="docreq-head">
                      <span>
                        <strong>{docRequest.title}</strong>
                        <span className="muted-small">
                          {" "}· {docRequest.client?.name || "Client"} · Due {formatDate(docRequest.dueDate)}
                          {docRequest.overdue ? " · Overdue" : ""}
                        </span>
                      </span>
                      <span className="badge badge-document">{docRequest.status.replaceAll("_", " ")}</span>
                    </div>
                    {docRequest.description ? <p className="muted-small">{docRequest.description}</p> : null}
                    {docRequest.reviewReason ? (
                      <p className="muted-small">Last review note: {docRequest.reviewReason}</p>
                    ) : null}

                    {docRequest.submissions?.length > 0 ? (
                      <ul className="docreq-submissions">
                        {docRequest.submissions.map((submission) => (
                          <li key={submission.id}>
                            <FileText aria-hidden="true" />
                            <span>
                              <strong>{submission.originalName}</strong>{" "}
                              <span className="muted-small">
                                {formatSize(submission.size)} · {formatDate(submission.submittedAt)} ·{" "}
                                {submission.status.replaceAll("_", " ")}
                                {submission.rejectionReason ? ` — ${submission.rejectionReason}` : ""}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="btn btn-quiet btn-small"
                              disabled={busyId === submission.id}
                              onClick={() => handleDownload(docRequest.id, submission)}
                            >
                              <Download aria-hidden="true" /> Review file
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="empty-note">No upload yet from your client.</p>
                    )}

                    {isRejecting ? (
                      <form
                        className="docreq-reject-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          runAction(docRequest.id, () => rejectDocumentRequest(caseId, docRequest.id, rejectReason), "Submission rejected — your client can upload a replacement.")
                            .then(() => { setRejectingId(""); setRejectReason(""); });
                        }}
                      >
                        <div className="field">
                          <label htmlFor={`reject-reason-${docRequest.id}`}>Reason (shown to your client)</label>
                          <input
                            id={`reject-reason-${docRequest.id}`}
                            required
                            minLength={3}
                            maxLength={500}
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="e.g. Wrong document — please upload the passport page."
                          />
                        </div>
                        <div className="row-actions">
                          <button type="submit" className="btn btn-danger btn-small" disabled={busyId === docRequest.id}>Reject submission</button>
                          <button type="button" className="btn btn-quiet btn-small" onClick={() => setRejectingId("")}>Back</button>
                        </div>
                      </form>
                    ) : (
                      <div className="row-actions docreq-actions">
                        {hasPending ? (
                          <>
                            <button type="button" className="btn btn-primary btn-small" disabled={busyId === docRequest.id}
                              onClick={() => runAction(docRequest.id, () => acceptDocumentRequest(caseId, docRequest.id), "Accepted — the document is now in this case's documents (private).")}>
                              <Check aria-hidden="true" /> Accept
                            </button>
                            <button type="button" className="btn btn-danger-quiet btn-small" disabled={busyId === docRequest.id}
                              onClick={() => setRejectingId(docRequest.id)}>
                              Reject
                            </button>
                          </>
                        ) : null}
                        {docRequest.status === "ACCEPTED" || docRequest.status === "REJECTED" ? (
                          <button type="button" className="btn btn-quiet btn-small" disabled={busyId === docRequest.id}
                            onClick={() => runAction(docRequest.id, () => requestReplacement(caseId, docRequest.id), "Replacement requested — your client can upload again.")}>
                            <RotateCcw aria-hidden="true" /> Request replacement
                          </button>
                        ) : null}
                        {docRequest.status !== "ACCEPTED" && docRequest.status !== "CANCELLED" ? (
                          <>
                            <button type="button" className="btn btn-quiet btn-small" disabled={busyId === docRequest.id}
                              onClick={() => {
                                setEditingId(docRequest.id);
                                setEditForm({
                                  title: docRequest.title,
                                  description: docRequest.description || "",
                                  dueDate: docRequest.dueDate ? new Date(docRequest.dueDate).toISOString().slice(0, 10) : "",
                                  priority: docRequest.priority,
                                });
                              }}>
                              <Pencil aria-hidden="true" /> Edit
                            </button>
                            <button type="button" className="btn btn-danger-quiet btn-small" disabled={busyId === docRequest.id}
                              onClick={() => { setCancelError(""); setCancelTarget(docRequest); }}>
                              <X aria-hidden="true" /> Cancel request
                            </button>
                          </>
                        ) : null}
                      </div>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {cancelTarget ? (
        <ConfirmDialog
          title="Cancel document request?"
          description={`"${cancelTarget.title}" will be cancelled and your client will no longer be able to upload against it. Uploaded history is kept.`}
          confirmLabel="Cancel request"
          pending={cancelling}
          error={cancelError}
          onCancel={() => setCancelTarget(null)}
          onConfirm={confirmCancel}
        />
      ) : null}
    </section>
  );
}
