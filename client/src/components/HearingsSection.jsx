import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CalendarPlus, Gavel, Pencil, Trash2 } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { createHearing, deleteHearing, listHearings, updateHearing } from "../hearingsApi.js";
import ConfirmDialog from "./ConfirmDialog.jsx";

const STATUS_OPTIONS = [
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "COMPLETED", label: "Completed" },
  { value: "ADJOURNED", label: "Adjourned" },
  { value: "CANCELLED", label: "Cancelled" },
];

const EMPTY_FORM = {
  hearingDate: "",
  court: "",
  purpose: "",
  status: "SCHEDULED",
  notes: "",
};

// ISO UTC stored -> value for <input type="datetime-local"> in local time.
function toLocalInputValue(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatHearingDate(iso) {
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

function HearingForm({ form, onChange, onSubmit, submitting, submitLabel, onCancel }) {
  const set = (field) => (event) => onChange({ ...form, [field]: event.target.value });
  return (
    <form className="hearing-form" onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor={`hearing-date-${submitLabel}`}>Date and time</label>
        <input
          id={`hearing-date-${submitLabel}`}
          type="datetime-local"
          required
          value={form.hearingDate}
          onChange={set("hearingDate")}
        />
      </div>
      <div className="field">
        <label htmlFor={`hearing-purpose-${submitLabel}`}>Purpose</label>
        <input
          id={`hearing-purpose-${submitLabel}`}
          type="text"
          maxLength={200}
          value={form.purpose}
          onChange={set("purpose")}
          placeholder="e.g. Status conference"
        />
      </div>
      <div className="field">
        <label htmlFor={`hearing-court-${submitLabel}`}>Court</label>
        <input
          id={`hearing-court-${submitLabel}`}
          type="text"
          maxLength={200}
          value={form.court}
          onChange={set("court")}
          placeholder="e.g. County Court"
        />
      </div>
      <div className="field">
        <label htmlFor={`hearing-status-${submitLabel}`}>Status</label>
        <select id={`hearing-status-${submitLabel}`} value={form.status} onChange={set("status")}>
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <div className="field hearing-form-notes">
        <label htmlFor={`hearing-notes-${submitLabel}`}>Notes</label>
        <textarea
          id={`hearing-notes-${submitLabel}`}
          maxLength={2000}
          rows={3}
          value={form.notes}
          onChange={set("notes")}
          placeholder="Preparation notes for this hearing"
        />
      </div>
      <div className="row-actions hearing-form-actions">
        <button type="submit" className="btn btn-primary btn-small" disabled={submitting}>
          {submitting ? "Saving…" : submitLabel}
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function HearingsSection({ caseId, onChanged }) {
  const [upcoming, setUpcoming] = useState([]);
  const [past, setPast] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState("");
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [upcomingResult, pastResult] = await Promise.all([
        listHearings(caseId, { when: "upcoming" }),
        listHearings(caseId, { when: "past" }),
      ]);
      setUpcoming(upcomingResult.data || []);
      setPast(pastResult.data || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load hearings.");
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
      hearingDate: new Date(values.hearingDate).toISOString(),
      court: values.court.trim() || null,
      purpose: values.purpose.trim() || null,
      status: values.status,
      notes: values.notes.trim() || null,
    };
  }

  async function handleCreate(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await createHearing(caseId, toPayload(form));
      setForm(EMPTY_FORM);
      setShowForm(false);
      setNotice("Hearing added.");
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the hearing.");
    } finally {
      setSubmitting(false);
    }
  }

  function startEdit(hearing) {
    setEditingId(hearing.id);
    setEditForm({
      hearingDate: toLocalInputValue(hearing.hearingDate),
      court: hearing.court || "",
      purpose: hearing.purpose || "",
      status: hearing.status,
      notes: hearing.notes || "",
    });
    setNotice("");
  }

  async function handleUpdate(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await updateHearing(caseId, editingId, toPayload(editForm));
      setEditingId("");
      setNotice("Hearing updated.");
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the hearing.");
    } finally {
      setSubmitting(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteHearing(caseId, deleteTarget.id);
      setDeleteTarget(null);
      setNotice("Hearing deleted.");
      await load();
      onChanged?.();
    } catch (err) {
      setDeleteError(
        err instanceof ApiError ? err.message : "Could not delete the hearing. Please try again."
      );
    } finally {
      setDeleting(false);
    }
  }

  function renderHearing(hearing) {
    if (editingId === hearing.id) {
      return (
        <li key={hearing.id} className="hearing-item" id={`hearing-${hearing.id}`}>
          <HearingForm
            form={editForm}
            onChange={setEditForm}
            onSubmit={handleUpdate}
            submitting={submitting}
            submitLabel="Save hearing"
            onCancel={() => setEditingId("")}
          />
        </li>
      );
    }
    return (
      <li key={hearing.id} className="hearing-item" id={`hearing-${hearing.id}`} tabIndex={-1}>
        <div className="hearing-main">
          <span className="document-icon" aria-hidden="true"><Gavel /></span>
          <div>
            <strong>{hearing.purpose || "Hearing"}</strong>
            <p className="muted-small">
              {formatHearingDate(hearing.hearingDate)}
              {hearing.court ? ` · ${hearing.court}` : ""}
            </p>
            {hearing.notes ? <p className="hearing-notes">{hearing.notes}</p> : null}
          </div>
        </div>
        <div className="row-actions">
          <span className="badge badge-document">{hearing.status.replaceAll("_", " ")}</span>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => startEdit(hearing)}>
            <Pencil aria-hidden="true" />
            Edit
          </button>
          <button
            type="button"
            className="icon-button icon-button-danger"
            aria-label={`Delete hearing ${hearing.purpose || ""}`}
            onClick={() => {
              setDeleteError("");
              setDeleteTarget(hearing);
            }}
          >
            <Trash2 aria-hidden="true" />
          </button>
        </div>
      </li>
    );
  }

  return (
    <section className="panel hearings-panel" aria-label="Hearings">
      <div className="profile-heading">
        <div>
          <p className="eyebrow">Court dates</p>
          <h2 className="section-title">Hearings</h2>
          <p className="muted-small">Scheduled and past hearings for this case, in your local time.</p>
        </div>
        {!showForm ? (
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() => {
              setShowForm(true);
              setNotice("");
            }}
          >
            <CalendarPlus aria-hidden="true" />
            Add hearing
          </button>
        ) : null}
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
        </div>
      ) : null}

      {showForm ? (
        <HearingForm
          form={form}
          onChange={setForm}
          onSubmit={handleCreate}
          submitting={submitting}
          submitLabel="Add hearing"
          onCancel={() => setShowForm(false)}
        />
      ) : null}

      {loading ? (
        <p className="muted-small" role="status">Loading hearings…</p>
      ) : (
        <>
          <div className="hearing-group">
            <h3 className="detail-heading">Upcoming</h3>
            {upcoming.length > 0 ? (
              <ul className="hearing-list">{upcoming.map(renderHearing)}</ul>
            ) : (
              <p className="empty-note">No upcoming hearings.</p>
            )}
          </div>
          <div className="hearing-group">
            <h3 className="detail-heading">Past</h3>
            {past.length > 0 ? (
              <ul className="hearing-list">{past.map(renderHearing)}</ul>
            ) : (
              <p className="empty-note">No past hearings recorded.</p>
            )}
          </div>
        </>
      )}

      {deleteTarget ? (
        <ConfirmDialog
          title="Delete hearing?"
          description={`Delete the hearing on ${formatHearingDate(deleteTarget.hearingDate)}${deleteTarget.purpose ? ` (${deleteTarget.purpose})` : ""}? This cannot be undone.`}
          pending={deleting}
          error={deleteError}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      ) : null}
    </section>
  );
}
