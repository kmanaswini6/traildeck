import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, Upload } from "./icons.jsx";
import { ApiError } from "../api.js";
import { createPortalUploadUrl, listPortalRequests, submitPortalUpload } from "../portalApi.js";

const STATUS_TEXT = {
  REQUESTED: "Waiting for your upload",
  UPLOADED: "Uploaded — waiting for your lawyer to review",
  UNDER_REVIEW: "Being reviewed by your lawyer",
  ACCEPTED: "Accepted — thank you",
  REJECTED: "Needs attention — see the note below",
  CANCELLED: "No longer needed",
};

function mimeFor(file) {
  if (file.type) return file.type;
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  return {
    pdf: "application/pdf",
    txt: "text/plain",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  }[ext] || "application/octet-stream";
}

export default function PortalRequestsSection({ caseId = null }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploadState, setUploadState] = useState({}); // requestId -> {busy,error,message}
  const fileRefs = useRef({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await listPortalRequests();
      setRequests(
        caseId ? (result.data || []).filter((r) => r.caseId === caseId) : result.data || []
      );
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

  async function handleUpload(docRequest) {
    const input = fileRefs.current[docRequest.id];
    const file = input?.files?.[0];
    if (!file) return;
    setUploadState((prev) => ({ ...prev, [docRequest.id]: { busy: true, message: "Uploading securely…" } }));
    try {
      const mimeType = mimeFor(file);
      const { uploadUrl, uploadKey } = await createPortalUploadUrl(docRequest.id, {
        originalName: file.name,
        mimeType,
        size: file.size,
      });
      const put = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": mimeType },
        body: file,
      });
      if (!put.ok) throw new ApiError({ status: put.status, code: "UPLOAD_FAILED", message: "The upload was rejected. Please try a different file." });
      await submitPortalUpload(docRequest.id, {
        uploadKey,
        originalName: file.name,
        mimeType,
        size: file.size,
      });
      setUploadState((prev) => ({ ...prev, [docRequest.id]: { message: "Uploaded — your lawyer will review it." } }));
      await load();
    } catch (err) {
      setUploadState((prev) => ({
        ...prev,
        [docRequest.id]: {
          error:
            err instanceof ApiError
              ? err.code === "SCANNER_NOT_CONFIGURED"
                ? "Secure upload scanning is not available yet. Please try again later or contact your lawyer."
                : err.message
              : "The upload failed. Please try again.",
        },
      }));
    }
  }

  return (
    <section className="panel portal-requests-panel" aria-label="Requested documents">
      <div className="profile-heading">
        <div>
          <p className="eyebrow">From your lawyer</p>
          <h2 className="section-title">Requested documents</h2>
          <p className="muted-small">
            Uploads are checked securely before your lawyer can see them.
          </p>
        </div>
      </div>

      {error ? (
        <div className="inline-alert inline-alert-error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {loading ? (
        <p className="muted-small" role="status">Loading requests…</p>
      ) : requests.length === 0 ? (
        <div className="empty-state compact-empty">
          <span className="empty-state-icon" aria-hidden="true"><FileText /></span>
          <h3>Nothing requested right now</h3>
          <p>When your lawyer needs a document from you, it will appear here.</p>
        </div>
      ) : (
        <ul className="portal-request-list">
          {requests.map((docRequest) => {
            const state = uploadState[docRequest.id] || {};
            const actionable = docRequest.status === "REQUESTED" || docRequest.status === "REJECTED";
            return (
              <li key={docRequest.id} className="portal-request-item">
                <div className="portal-request-head">
                  <strong>{docRequest.title}</strong>
                  <span className="badge badge-document">{STATUS_TEXT[docRequest.status] || docRequest.status}</span>
                </div>
                {!caseId && docRequest.caseTitle ? (
                  <p className="muted-small">
                    {docRequest.caseTitle}
                    {docRequest.caseNumber ? ` (${docRequest.caseNumber})` : ""}
                  </p>
                ) : null}
                {docRequest.description ? <p className="muted-small">{docRequest.description}</p> : null}
                <p className="muted-small">
                  {docRequest.dueDate ? `Please send by ${new Date(docRequest.dueDate).toLocaleDateString()}. ` : ""}
                  {docRequest.overdue ? "This is past its due date — uploading still helps." : ""}
                </p>
                {docRequest.reviewReason && docRequest.status === "REJECTED" ? (
                  <p className="portal-request-reason">Your lawyer&apos;s note: {docRequest.reviewReason}</p>
                ) : null}

                {docRequest.submissions?.length > 0 ? (
                  <ul className="portal-request-submissions">
                    {docRequest.submissions.map((s) => (
                      <li key={s.id}>
                        <CheckCircle2 aria-hidden="true" />
                        <span>
                          {s.originalName} — {s.status === "ACCEPTED" ? "accepted" : s.status === "REJECTED" ? "needs attention" : "waiting for review"}
                          {s.rejectionReason ? `: ${s.rejectionReason}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {actionable ? (
                  <div className="portal-upload-row">
                    <label className="sr-only" htmlFor={`portal-upload-${docRequest.id}`}>
                      Choose a file for {docRequest.title}
                    </label>
                    <input
                      id={`portal-upload-${docRequest.id}`}
                      ref={(node) => { fileRefs.current[docRequest.id] = node; }}
                      type="file"
                      accept=".pdf,.txt,.doc,.docx,.png,.jpg,.jpeg"
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-small"
                      disabled={state.busy}
                      onClick={() => handleUpload(docRequest)}
                    >
                      <Upload aria-hidden="true" />
                      {state.busy ? "Uploading…" : docRequest.status === "REJECTED" ? "Upload replacement" : "Upload document"}
                    </button>
                  </div>
                ) : null}
                {state.message ? <p className="muted-small" role="status">{state.message}</p> : null}
                {state.error ? (
                  <div className="inline-alert inline-alert-error" role="alert">
                    <AlertTriangle aria-hidden="true" />
                    <p>{state.error}</p>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
