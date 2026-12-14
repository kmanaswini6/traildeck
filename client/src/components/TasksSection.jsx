import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, ClipboardList, Pencil, RotateCcw, Trash2 } from "./icons.jsx";
import { ApiError } from "../api.js";
import { completeTask, createTask, deleteTask, listTasks, reopenTask, updateTask } from "../tasksApi.js";
import { listCases } from "../casesApi.js";
import ConfirmDialog from "./ConfirmDialog.jsx";

const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"];
const STATUSES = ["PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

function formatDue(value) {
  if (!value) return "No due date";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function toLocalInput(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const emptyForm = (caseId) => ({
  title: "",
  description: "",
  notes: "",
  dueAt: "",
  priority: "MEDIUM",
  status: "PENDING",
  caseId: caseId || "",
});

export default function TasksSection({ fixedCaseId = null, onChanged }) {
  const [tasks, setTasks] = useState([]);
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filters, setFilters] = useState({
    q: "",
    status: "",
    priority: "",
    when: "",
    caseId: fixedCaseId || "",
    sortBy: "dueAt",
  });
  const [form, setForm] = useState(emptyForm(fixedCaseId));
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [editForm, setEditForm] = useState(emptyForm(fixedCaseId));
  const [busyId, setBusyId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = {};
      if (filters.status) params.status = filters.status;
      if (filters.priority) params.priority = filters.priority;
      if (filters.when) params.when = filters.when;
      if (filters.q) params.q = filters.q;
      const effectiveCaseId = fixedCaseId || filters.caseId;
      if (effectiveCaseId) params.caseId = effectiveCaseId;
      params.sortBy = filters.sortBy;
      params.pageSize = 100;
      const result = await listTasks(params);
      setTasks(result.data || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load tasks.");
    } finally {
      setLoading(false);
    }
  }, [filters, fixedCaseId]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (fixedCaseId) return;
    listCases({ pageSize: 100 })
      .then((result) => setCases(result.data || []))
      .catch(() => setCases([]));
  }, [fixedCaseId]);

  function dueBadge(task) {
    if (!task.dueAt || task.status === "COMPLETED" || task.status === "CANCELLED") return null;
    const due = new Date(task.dueAt).getTime();
    if (due < now) return <span className="badge badge-review">Overdue</span>;
    if (due < now + 86400000) return <span className="badge badge-ai">Due soon</span>;
    return null;
  }

  function toPayload(values) {
    return {
      title: values.title.trim(),
      description: values.description.trim() || null,
      notes: values.notes.trim() || null,
      dueAt: values.dueAt ? new Date(values.dueAt).toISOString() : null,
      priority: values.priority,
      status: values.status,
      caseId: values.caseId || null,
    };
  }

  async function handleCreate(event) {
    event.preventDefault();
    setCreating(true);
    setError("");
    try {
      await createTask(toPayload(form));
      setForm(emptyForm(fixedCaseId));
      setNotice("Task created.");
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the task.");
    } finally {
      setCreating(false);
    }
  }

  function startEdit(task) {
    setEditingId(task.id);
    setEditForm({
      title: task.title,
      description: task.description || "",
      notes: task.notes || "",
      dueAt: toLocalInput(task.dueAt),
      priority: task.priority,
      status: task.status,
      caseId: task.caseId || "",
    });
  }

  async function handleUpdate(event) {
    event.preventDefault();
    setBusyId(editingId);
    setError("");
    try {
      await updateTask(editingId, toPayload(editForm));
      setEditingId("");
      setNotice("Task updated.");
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the task.");
    } finally {
      setBusyId("");
    }
  }

  async function handleToggleComplete(task) {
    setBusyId(task.id);
    setError("");
    try {
      if (task.status === "COMPLETED") await reopenTask(task.id);
      else await completeTask(task.id);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the task.");
    } finally {
      setBusyId("");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteTask(deleteTarget.id);
      setDeleteTarget(null);
      setNotice("Task deleted.");
      await load();
      onChanged?.();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Could not delete the task.");
    } finally {
      setDeleting(false);
    }
  }

  function renderForm(values, setValues, onSubmit, submitLabel, onCancel) {
    const slug = submitLabel.toLowerCase().replace(/\s+/g, "-");
    const set = (field) => (e) => setValues({ ...values, [field]: e.target.value });
    return (
      <form className="task-form" onSubmit={onSubmit}>
        <div className="field">
          <label htmlFor={`task-title-${slug}`}>Title</label>
          <input id={`task-title-${slug}`} required maxLength={200} value={values.title} onChange={set("title")} />
        </div>
        {!fixedCaseId ? (
          <div className="field">
            <label htmlFor={`task-case-${slug}`}>Case (optional)</label>
            <select id={`task-case-${slug}`} value={values.caseId} onChange={set("caseId")}>
              <option value="">No case</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>{c.caseNumber} — {c.title}</option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor={`task-due-${slug}`}>Due date &amp; time (optional)</label>
          <input id={`task-due-${slug}`} type="datetime-local" value={values.dueAt} onChange={set("dueAt")} />
        </div>
        <div className="field">
          <label htmlFor={`task-priority-${slug}`}>Priority</label>
          <select id={`task-priority-${slug}`} value={values.priority} onChange={set("priority")}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p.charAt(0) + p.slice(1).toLowerCase()}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`task-status-${slug}`}>Status</label>
          <select id={`task-status-${slug}`} value={values.status} onChange={set("status")}>
            {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
          </select>
        </div>
        <div className="field task-form-wide">
          <label htmlFor={`task-desc-${slug}`}>Description</label>
          <textarea id={`task-desc-${slug}`} rows={2} maxLength={2000} value={values.description} onChange={set("description")} />
        </div>
        <div className="field task-form-wide">
          <label htmlFor={`task-notes-${slug}`}>Notes</label>
          <textarea id={`task-notes-${slug}`} rows={2} maxLength={2000} value={values.notes} onChange={set("notes")} />
        </div>
        <div className="row-actions task-form-wide">
          <button type="submit" className="btn btn-primary btn-small" disabled={creating || busyId}>
            {submitLabel}
          </button>
          {onCancel ? (
            <button type="button" className="btn btn-quiet btn-small" onClick={onCancel}>Cancel</button>
          ) : null}
        </div>
      </form>
    );
  }

  return (
    <section className="panel tasks-panel" aria-label={fixedCaseId ? "Case tasks" : "Tasks"}>
      <div className="profile-heading">
        <div>
          <p className="eyebrow">Work queue</p>
          <h2 className="section-title">{fixedCaseId ? "Case tasks" : "Tasks & deadlines"}</h2>
        </div>
        <span className="badge badge-document">
          <ClipboardList aria-hidden="true" />
          {tasks.length} shown
        </span>
      </div>

      {notice ? <div className="inline-alert inline-alert-success" role="status"><p>{notice}</p></div> : null}
      {error ? (
        <div className="inline-alert inline-alert-error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {!fixedCaseId ? (
        <div className="task-filters" aria-label="Task filters">
          <div className="field">
            <label htmlFor="task-search">Search</label>
            <input id="task-search" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Title, description, notes" />
          </div>
          <div className="field">
            <label htmlFor="task-filter-status">Status</label>
            <select id="task-filter-status" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="task-filter-priority">Priority</label>
            <select id="task-filter-priority" value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })}>
              <option value="">All priorities</option>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p.charAt(0) + p.slice(1).toLowerCase()}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="task-filter-when">Due</label>
            <select id="task-filter-when" value={filters.when} onChange={(e) => setFilters({ ...filters, when: e.target.value })}>
              <option value="">Any time</option>
              <option value="overdue">Overdue</option>
              <option value="today">Due today</option>
              <option value="upcoming">Upcoming</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="task-filter-case">Case</label>
            <select id="task-filter-case" value={filters.caseId} onChange={(e) => setFilters({ ...filters, caseId: e.target.value })}>
              <option value="">All cases</option>
              {cases.map((c) => <option key={c.id} value={c.id}>{c.caseNumber} — {c.title}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="task-sort">Sort by</label>
            <select id="task-sort" value={filters.sortBy} onChange={(e) => setFilters({ ...filters, sortBy: e.target.value })}>
              <option value="dueAt">Due date</option>
              <option value="priority">Priority</option>
              <option value="createdAt">Recently created</option>
            </select>
          </div>
        </div>
      ) : null}

      <h3 className="detail-heading">New task</h3>
      {renderForm(form, setForm, handleCreate, "Create task", null)}

      {loading ? (
        <p className="muted-small" role="status">Loading tasks…</p>
      ) : tasks.length === 0 ? (
        <div className="empty-state compact-empty">
          <span className="empty-state-icon" aria-hidden="true"><ClipboardList /></span>
          <h3>No tasks match</h3>
          <p>Create a task above, or clear filters to see pending work.</p>
        </div>
      ) : (
        <ul className="task-list">
          {tasks.map((task) => (
            <li key={task.id} className="task-item">
              {editingId === task.id ? (
                renderForm(editForm, setEditForm, handleUpdate, "Save task", () => setEditingId(""))
              ) : (
                <>
                  <div className="task-main">
                    <strong className={task.status === "COMPLETED" ? "task-title-done" : undefined}>{task.title}</strong>
                    <span className="muted-small">
                      {formatDue(task.dueAt)}
                      {task.case ? (
                        <> · <Link className="text-link" to={`/cases/${task.case.id}`}>{task.case.caseNumber} — {task.case.title}</Link></>
                      ) : " · No case"}
                      {task.case?.client ? ` · ${task.case.client.name}` : ""}
                    </span>
                    {task.description ? <p className="task-desc">{task.description}</p> : null}
                    {task.notes ? <p className="muted-small">{task.notes}</p> : null}
                  </div>
                  <div className="row-actions">
                    {dueBadge(task)}
                    <span className="badge">{task.priority}</span>
                    <span className="badge badge-document">{task.status.replaceAll("_", " ")}</span>
                    {task.status === "COMPLETED" ? (
                      <button type="button" className="btn btn-quiet btn-small" disabled={busyId === task.id} onClick={() => handleToggleComplete(task)}>
                        <RotateCcw aria-hidden="true" /> Reopen
                      </button>
                    ) : task.status !== "CANCELLED" ? (
                      <button type="button" className="btn btn-quiet btn-small" disabled={busyId === task.id} onClick={() => handleToggleComplete(task)}>
                        <Check aria-hidden="true" /> Complete
                      </button>
                    ) : null}
                    <button type="button" className="btn btn-quiet btn-small" disabled={busyId === task.id} onClick={() => startEdit(task)}>
                      <Pencil aria-hidden="true" /> Edit
                    </button>
                    <button
                      type="button"
                      className="icon-button icon-button-danger"
                      aria-label={`Delete task ${task.title}`}
                      disabled={busyId === task.id}
                      onClick={() => { setDeleteError(""); setDeleteTarget(task); }}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {deleteTarget ? (
        <ConfirmDialog
          title="Delete task?"
          description={`Delete "${deleteTarget.title}"? This cannot be undone.`}
          pending={deleting}
          error={deleteError}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      ) : null}

    </section>
  );
}
