import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError } from "../api.js";
import { safeInternalPath, useAuth } from "../auth.jsx";
import AuthLayout from "../components/AuthLayout.jsx";
import { focusFirstInvalidField } from "../formAccessibility.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeInternalPath(params.get("next"));

  const [values, setValues] = useState({ name: "", email: "", password: "" });
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to={next} replace />;
  }

  function update(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function validate() {
    const errors = {};
    const name = values.name.trim();
    const email = values.email.trim();
    if (!name) errors.name = "Name is required.";
    else if (name.length > 100) errors.name = "Name must be 100 characters or fewer.";
    if (!email) errors.email = "Email is required.";
    else if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      errors.email = "Enter a valid email address.";
    }
    if (values.password.length < 8) {
      errors.password = "Password must be at least 8 characters.";
    } else if (values.password.length > 72) {
      errors.password = "Password must be 72 characters or fewer.";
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

    setSubmitting(true);
    try {
      await register(values.name.trim(), values.email.trim(), values.password);
      navigate(next, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") {
        const mapped = {};
        for (const detail of err.details) {
          if (detail?.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
        if (Object.keys(mapped).length === 0) setFormError(err.message);
        else focusFirstInvalidField(form);
      } else if (err instanceof ApiError && err.code === "EMAIL_IN_USE") {
        setFieldErrors({ email: "An account with this email already exists." });
        focusFirstInvalidField(form);
      } else if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <section className="auth-panel" aria-labelledby="register-title">
        <p className="eyebrow">Lawyer access</p>
        <h1 id="register-title" className="page-title">Create your lawyer account</h1>
        <p className="page-subtitle">
          Set up your TrailDeck lawyer workspace. Client portal accounts are
          created by invitation from your lawyer.
        </p>

        <form className="form" onSubmit={handleSubmit} noValidate>
          {formError ? <p className="form-error" role="alert">{formError}</p> : null}

          <div className="field">
            <label htmlFor="register-name">Name</label>
            <input
              id="register-name"
              name="name"
              autoComplete="name"
              required
              maxLength={100}
              value={values.name}
              onChange={(event) => update("name", event.target.value)}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? "register-name-error" : undefined}
            />
            {fieldErrors.name ? <p className="field-error" id="register-name-error">{fieldErrors.name}</p> : null}
          </div>

          <div className="field">
            <label htmlFor="register-email">Email</label>
            <input
              id="register-email"
              type="email"
              name="email"
              autoComplete="email"
              required
              maxLength={254}
              value={values.email}
              onChange={(event) => update("email", event.target.value)}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "register-email-error" : undefined}
            />
            {fieldErrors.email ? <p className="field-error" id="register-email-error">{fieldErrors.email}</p> : null}
          </div>

          <div className="field">
            <label htmlFor="register-password">Password</label>
            <input
              id="register-password"
              type="password"
              name="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={72}
              value={values.password}
              onChange={(event) => update("password", event.target.value)}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={
                fieldErrors.password
                  ? "register-password-error register-password-hint"
                  : "register-password-hint"
              }
            />
            <p className="field-hint" id="register-password-hint">
              Use at least 8 characters.
            </p>
            {fieldErrors.password ? <p className="field-error" id="register-password-error">{fieldErrors.password}</p> : null}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={submitting}
            aria-busy={submitting}
          >
            {submitting ? "Creating account…" : "Create account"}
          </button>
        </form>

        <p className="auth-switch">
          Already have an account?{" "}
          <Link to={next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`}>
            Sign in
          </Link>
        </p>
      </section>
    </AuthLayout>
  );
}
