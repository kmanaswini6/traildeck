import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle } from "../components/icons.jsx";
import { ApiError } from "../api.js";
import { useAuth } from "../auth.jsx";
import AuthLayout from "../components/AuthLayout.jsx";
import { focusFirstInvalidField } from "../formAccessibility.js";

export default function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const { user, acceptInvite } = useAuth();
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user?.role === "CLIENT") {
    return <Navigate to="/portal" replace />;
  }

  function validate() {
    const errors = {};
    if (!password) errors.password = "Password is required.";
    else if (password.length < 8) errors.password = "Password must be at least 8 characters.";
    else if (password.length > 72) errors.password = "Password must be at most 72 characters.";
    if (confirmPassword !== password) errors.confirmPassword = "Passwords do not match.";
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
      await acceptInvite(token, password);
      navigate("/portal", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "INVALID_INVITE") {
        setFormError("This invitation link is invalid or has expired. Ask your lawyer for a new invitation.");
      } else if (err instanceof ApiError && err.code === "EMAIL_IN_USE") {
        setFormError("An account with this email already exists. Try signing in instead.");
      } else if (err instanceof ApiError && err.code === "VALIDATION_ERROR") {
        const mapped = {};
        for (const detail of err.details || []) {
          if (detail?.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
        if (Object.keys(mapped).length === 0) setFormError(err.message);
        else focusFirstInvalidField(form);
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
      <section className="auth-panel" aria-labelledby="accept-title">
        <p className="eyebrow">Client portal invitation</p>
        <h1 id="accept-title" className="page-title">
          Set up your portal account
        </h1>
        <p className="page-subtitle">
          Your lawyer invited you to view your case information and shared documents.
          Choose a password to finish setting up access.
        </p>

        {!token ? (
          <div className="status-panel status-panel-error" role="alert">
            <span className="status-panel-icon" aria-hidden="true"><AlertTriangle /></span>
            <div>
              <h2 className="section-title">Invitation link is incomplete</h2>
              <p>
                This page needs the invitation token from your lawyer&apos;s link.
                Ask your lawyer to send the full link again.
              </p>
            </div>
          </div>
        ) : (
          <form className="form" onSubmit={handleSubmit} noValidate>
            {formError ? (
              <p className="form-error" role="alert">{formError}</p>
            ) : null}

            <div className="field">
              <label htmlFor="accept-password">New password</label>
              <input
                id="accept-password"
                type="password"
                name="password"
                autoComplete="new-password"
                required
                maxLength={72}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "accept-password-error" : undefined}
              />
              {fieldErrors.password ? (
                <p className="field-error" id="accept-password-error">{fieldErrors.password}</p>
              ) : (
                <p className="muted-small">At least 8 characters.</p>
              )}
            </div>

            <div className="field">
              <label htmlFor="accept-confirm">Confirm password</label>
              <input
                id="accept-confirm"
                type="password"
                name="confirmPassword"
                autoComplete="new-password"
                required
                maxLength={72}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={fieldErrors.confirmPassword ? "accept-confirm-error" : undefined}
              />
              {fieldErrors.confirmPassword ? (
                <p className="field-error" id="accept-confirm-error">{fieldErrors.confirmPassword}</p>
              ) : null}
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting ? "Setting up…" : "Accept invitation"}
            </button>
          </form>
        )}

        <p className="auth-switch">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </section>
    </AuthLayout>
  );
}
