import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { createCase, getCase, patchCase } from "../casesApi.js";
import { listAllClients } from "../clientsApi.js";
import { PageSkeleton } from "../components/Skeletons.jsx";
import { focusFirstInvalidField } from "../formAccessibility.js";

const EMPTY_VALUES = {
  title: "", caseNumber: "", clientId: "", court: "", type: "", opposingParty: "", status: "OPEN",
};
const STATUSES = ["OPEN", "IN_PROGRESS", "CLOSED"];

export default function CaseForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedClientId = isEdit ? "" : searchParams.get("clientId") || "";
  const [clients, setClients] = useState([]);
  const [original, setOriginal] = useState(null);
  const [values, setValues] = useState({ ...EMPTY_VALUES, clientId: preselectedClientId });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const requests = [listAllClients()];
    if (isEdit) requests.push(getCase(id));
    Promise.all(requests)
      .then(([clientRows, caseResult]) => {
        if (!active) return;
        setClients(clientRows);
        if (caseResult) {
          const record = caseResult.case;
          setOriginal(record);
          setValues({
            title: record.title,
            caseNumber: record.caseNumber,
            clientId: record.clientId,
            court: record.court || "",
            type: record.type || "",
            opposingParty: record.opposingParty || "",
            status: record.status,
          });
        }
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof ApiError ? err.message : "Could not load the form.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, isEdit, reloadKey]);

  function retryLoad() {
    setLoading(true);
    setLoadError("");
    setReloadKey((current) => current + 1);
  }

  function update(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function validate() {
    const errors = {};
    if (!values.title.trim()) errors.title = "Title is required.";
    else if (values.title.trim().length > 200) errors.title = "Title must be 200 characters or fewer.";
    if (!values.caseNumber.trim()) errors.caseNumber = "Case number is required.";
    else if (values.caseNumber.trim().length > 50) errors.caseNumber = "Case number must be 50 characters or fewer.";
    if (!values.clientId) errors.clientId = "Select a client.";
    if (values.court.trim().length > 150) errors.court = "Court must be 150 characters or fewer.";
    if (values.type.trim().length > 100) errors.type = "Type must be 100 characters or fewer.";
    if (values.opposingParty.trim().length > 200) errors.opposingParty = "Opposing party must be 200 characters or fewer.";
    if (!STATUSES.includes(values.status)) errors.status = "Select a valid status.";
    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setFormError("");
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstInvalidField(form);
      return;
    }

    const next = {
      title: values.title.trim(),
      caseNumber: values.caseNumber.trim(),
      clientId: values.clientId,
      court: values.court.trim(),
      type: values.type.trim(),
      opposingParty: values.opposingParty.trim(),
      status: values.status,
    };
    let body;
    if (isEdit) {
      body = {};
      for (const field of Object.keys(next)) {
        if (next[field] !== (original[field] || "")) {
          body[field] = next[field] || null;
        }
      }
      if (Object.keys(body).length === 0) {
        setFormError("No changes to save.");
        return;
      }
    } else {
      body = {
        ...next,
        court: next.court || null,
        type: next.type || null,
        opposingParty: next.opposingParty || null,
      };
    }

    setSubmitting(true);
    try {
      if (isEdit) {
        await patchCase(id, body);
        navigate(`/cases/${id}`, { state: { notice: "Case changes saved." } });
      } else {
        await createCase(body);
        navigate("/cases", { state: { notice: `${next.title} was created.` } });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") {
        const mapped = {};
        for (const detail of err.details) {
          if (detail?.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
        if (Object.keys(mapped).length === 0) setFormError(err.message);
        else focusFirstInvalidField(form);
      } else if (err instanceof ApiError && err.code === "CASE_NUMBER_IN_USE") {
        setFieldErrors({ caseNumber: "This case number is already in use." });
        focusFirstInvalidField(form);
      } else if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError("Could not save the case. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="app-shell narrow-shell" id="main-content">
        <PageSkeleton label="Loading case form" />
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="app-shell narrow-shell" id="main-content">
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h1 className="page-title">Case form unavailable</h1>
            <p>{loadError}</p>
          </div>
          <div className="status-panel-actions">
            <button type="button" className="btn btn-primary" onClick={retryLoad}>Retry</button>
            <Link to="/cases" className="btn btn-quiet">
              <ArrowLeft aria-hidden="true" />
              Back to cases
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="app-shell narrow-shell" id="main-content">
      <nav className="back-row" aria-label="Breadcrumb">
        <Link to={isEdit ? `/cases/${id}` : "/cases"} className="back-link">
          <ArrowLeft aria-hidden="true" />
          {isEdit ? "Back to case" : "All cases"}
        </Link>
      </nav>

      <header className="app-header">
        <div>
          <p className="eyebrow">Cases</p>
          <h1 className="page-title">{isEdit ? "Edit case" : "Create case"}</h1>
          <p className="page-subtitle">
            {isEdit
              ? "Update the matter details and current status."
              : "Create a matter and associate it with a client."}
          </p>
        </div>
      </header>

      <section className="panel form-panel">
        <form className="form" onSubmit={handleSubmit} noValidate>
          {formError ? <p className="form-error" role="alert">{formError}</p> : null}

          {clients.length === 0 ? (
            <div className="inline-alert inline-alert-warning">
              <AlertTriangle aria-hidden="true" />
              <p>
                Add a client before creating a case.{" "}
                <Link to="/clients/new" className="text-link">Add a client</Link>
              </p>
            </div>
          ) : null}

          <div className="form-section">
            <div className="form-section-heading">
              <h2 className="section-title">Case identity</h2>
              <p className="muted-small">The reference details used across your workspace.</p>
            </div>
            <div className="form-grid">
              <div className="field field-span-2">
                <label htmlFor="case-title">Title <span aria-hidden="true">*</span></label>
                <input id="case-title" value={values.title} required maxLength={200} onChange={(event) => update("title", event.target.value)} aria-invalid={Boolean(fieldErrors.title)} aria-describedby={fieldErrors.title ? "case-title-error" : undefined} />
                {fieldErrors.title ? <p className="field-error" id="case-title-error">{fieldErrors.title}</p> : null}
              </div>

              <div className="field">
                <label htmlFor="case-number">Case number <span aria-hidden="true">*</span></label>
                <input id="case-number" value={values.caseNumber} required maxLength={50} onChange={(event) => update("caseNumber", event.target.value)} aria-invalid={Boolean(fieldErrors.caseNumber)} aria-describedby={fieldErrors.caseNumber ? "case-number-error" : undefined} />
                {fieldErrors.caseNumber ? <p className="field-error" id="case-number-error">{fieldErrors.caseNumber}</p> : null}
              </div>

              <div className="field">
                <label htmlFor="case-form-client">Client <span aria-hidden="true">*</span></label>
                <select id="case-form-client" value={values.clientId} required onChange={(event) => update("clientId", event.target.value)} aria-invalid={Boolean(fieldErrors.clientId)} aria-describedby={fieldErrors.clientId ? "case-client-error" : undefined}>
                  <option value="">Select a client</option>
                  {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                </select>
                {fieldErrors.clientId ? <p className="field-error" id="case-client-error">{fieldErrors.clientId}</p> : null}
              </div>

              <div className="field">
                <label htmlFor="case-form-status">Status</label>
                <select id="case-form-status" value={values.status} onChange={(event) => update("status", event.target.value)} aria-invalid={Boolean(fieldErrors.status)} aria-describedby={fieldErrors.status ? "case-status-error" : undefined}>
                  <option value="OPEN">Open</option>
                  <option value="IN_PROGRESS">In progress</option>
                  <option value="CLOSED">Closed</option>
                </select>
                {fieldErrors.status ? <p className="field-error" id="case-status-error">{fieldErrors.status}</p> : null}
              </div>
            </div>
          </div>

          <div className="form-section">
            <div className="form-section-heading">
              <h2 className="section-title">Court and parties</h2>
              <p className="muted-small">Optional context for the matter record.</p>
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="case-court">Court</label>
                <input id="case-court" value={values.court} maxLength={150} onChange={(event) => update("court", event.target.value)} aria-invalid={Boolean(fieldErrors.court)} aria-describedby={fieldErrors.court ? "case-court-error" : undefined} />
                {fieldErrors.court ? <p className="field-error" id="case-court-error">{fieldErrors.court}</p> : null}
              </div>

              <div className="field">
                <label htmlFor="case-type">Type</label>
                <input id="case-type" value={values.type} maxLength={100} onChange={(event) => update("type", event.target.value)} aria-invalid={Boolean(fieldErrors.type)} aria-describedby={fieldErrors.type ? "case-type-error" : undefined} />
                {fieldErrors.type ? <p className="field-error" id="case-type-error">{fieldErrors.type}</p> : null}
              </div>

              <div className="field field-span-2">
                <label htmlFor="case-opposing">Opposing party</label>
                <input id="case-opposing" value={values.opposingParty} maxLength={200} onChange={(event) => update("opposingParty", event.target.value)} aria-invalid={Boolean(fieldErrors.opposingParty)} aria-describedby={fieldErrors.opposingParty ? "case-opposing-error" : undefined} />
                {fieldErrors.opposingParty ? <p className="field-error" id="case-opposing-error">{fieldErrors.opposingParty}</p> : null}
              </div>
            </div>
          </div>

          <div className="form-actions">
            <Link to={isEdit ? `/cases/${id}` : "/cases"} className="btn btn-quiet">Cancel</Link>
            <button type="submit" className="btn btn-primary" disabled={submitting || clients.length === 0} aria-busy={submitting}>
              {submitting ? "Saving…" : isEdit ? "Save changes" : "Create case"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
