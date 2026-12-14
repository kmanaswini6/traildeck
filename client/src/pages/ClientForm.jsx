import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { createClient, getClient, patchClient } from "../clientsApi.js";
import { PageSkeleton } from "../components/Skeletons.jsx";
import { focusFirstInvalidField } from "../formAccessibility.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[0-9+\-() ]+$/;
const EMPTY_VALUES = { name: "", email: "", phone: "" };

export default function ClientForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const [original, setOriginal] = useState(null);
  const [values, setValues] = useState(EMPTY_VALUES);
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!isEdit) return;
    let active = true;
    getClient(id)
      .then(({ client }) => {
        if (!active) return;
        setOriginal(client);
        setValues({
          name: client.name || "",
          email: client.email || "",
          phone: client.phone || "",
        });
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof ApiError ? err.message : "Could not load the client.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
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
    const name = values.name.trim();
    const email = values.email.trim();
    const phone = values.phone.trim();
    if (!name) errors.name = "Name is required.";
    else if (name.length > 100) errors.name = "Name must be 100 characters or fewer.";
    if (email && (!EMAIL_PATTERN.test(email) || email.length > 254)) {
      errors.email = "Enter a valid email address.";
    }
    if (phone && (phone.length < 5 || phone.length > 20 || !PHONE_PATTERN.test(phone))) {
      errors.phone = "Use 5–20 digits, spaces, +, -, (, or ).";
    }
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
      name: values.name.trim(),
      email: values.email.trim(),
      phone: values.phone.trim(),
    };
    let body;
    if (isEdit) {
      body = {};
      for (const field of ["name", "email", "phone"]) {
        if (next[field] !== (original[field] || "")) {
          body[field] = next[field] || null;
        }
      }
      if (Object.keys(body).length === 0) {
        setFormError("No changes to save.");
        return;
      }
    } else {
      body = { name: next.name, email: next.email || null, phone: next.phone || null };
    }

    setSubmitting(true);
    try {
      if (isEdit) {
        await patchClient(id, body);
        navigate(`/clients/${id}`, { state: { notice: "Client details saved." } });
      } else {
        await createClient(body);
        navigate("/clients", { state: { notice: `${next.name} was added.` } });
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
      } else if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError("Could not save the client. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="app-shell narrow-shell" id="main-content">
        <PageSkeleton label="Loading client" />
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="app-shell narrow-shell" id="main-content">
        <div className="status-panel status-panel-error" role="alert">
          <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
          <div>
            <h1 className="page-title">Client unavailable</h1>
            <p>{loadError}</p>
          </div>
          <div className="status-panel-actions">
            <button type="button" className="btn btn-primary" onClick={retryLoad}>Retry</button>
            <Link to="/clients" className="btn btn-quiet">
              <ArrowLeft aria-hidden="true" />
              Back to clients
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="app-shell narrow-shell" id="main-content">
      <nav className="back-row" aria-label="Breadcrumb">
        <Link to={isEdit ? `/clients/${id}` : "/clients"} className="back-link">
          <ArrowLeft aria-hidden="true" />
          {isEdit ? "Back to client" : "All clients"}
        </Link>
      </nav>

      <header className="app-header">
        <div>
          <p className="eyebrow">Clients</p>
          <h1 className="page-title">{isEdit ? "Edit client" : "Add client"}</h1>
          <p className="page-subtitle">
            {isEdit
              ? "Update the contact details held for this client."
              : "Create a record for a new client relationship."}
          </p>
        </div>
      </header>

      <section className="panel form-panel">
        <div className="form-panel-heading">
          <h2 className="section-title">Contact information</h2>
          <p className="muted-small">Name is required. Email and phone are optional.</p>
        </div>
        <form className="form" onSubmit={handleSubmit} noValidate>
          {formError ? <p className="form-error" role="alert">{formError}</p> : null}

          <div className="form-grid">
            <div className="field field-span-2">
              <label htmlFor="client-name">Name <span aria-hidden="true">*</span></label>
              <input
                id="client-name"
                value={values.name}
                required
                maxLength={100}
                onChange={(event) => update("name", event.target.value)}
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? "client-name-error" : undefined}
              />
              {fieldErrors.name ? <p className="field-error" id="client-name-error">{fieldErrors.name}</p> : null}
            </div>

            <div className="field">
              <label htmlFor="client-email">Email</label>
              <input
                id="client-email"
                type="email"
                value={values.email}
                maxLength={254}
                onChange={(event) => update("email", event.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? "client-email-error" : undefined}
              />
              {fieldErrors.email ? <p className="field-error" id="client-email-error">{fieldErrors.email}</p> : null}
            </div>

            <div className="field">
              <label htmlFor="client-phone">Phone</label>
              <input
                id="client-phone"
                type="tel"
                value={values.phone}
                maxLength={20}
                onChange={(event) => update("phone", event.target.value)}
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={fieldErrors.phone ? "client-phone-error" : undefined}
              />
              {fieldErrors.phone ? <p className="field-error" id="client-phone-error">{fieldErrors.phone}</p> : null}
            </div>
          </div>

          <div className="form-actions">
            <Link to={isEdit ? `/clients/${id}` : "/clients"} className="btn btn-quiet">Cancel</Link>
            <button type="submit" className="btn btn-primary" disabled={submitting} aria-busy={submitting}>
              {submitting ? "Saving…" : isEdit ? "Save changes" : "Add client"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
