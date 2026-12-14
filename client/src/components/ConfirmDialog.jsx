import { useEffect, useId, useRef } from "react";
import { AlertTriangle } from "../components/icons.jsx";

export default function ConfirmDialog({
  title,
  description,
  confirmLabel = "Delete",
  pending = false,
  error = "",
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const previousFocus = useRef(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    previousFocus.current = document.activeElement;
    document.body.classList.add("modal-open");
    const timer = setTimeout(() => cancelRef.current?.focus(), 0);
    return () => {
      clearTimeout(timer);
      document.body.classList.remove("modal-open");
      const previous = previousFocus.current;
      if (previous instanceof HTMLElement && document.contains(previous)) {
        previous.focus();
      }
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape" && !pending) {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = dialogRef.current?.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable || focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onCancel, pending]);

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onCancel();
      }}
    >
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-busy={pending}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        ref={dialogRef}
      >
        <div className="dialog-icon" aria-hidden="true">
          <AlertTriangle />
        </div>
        <div className="dialog-copy">
          <h2 id={titleId} className="section-title">{title}</h2>
          <p className="dialog-description" id={descriptionId}>{description}</p>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
        </div>
        <div className="dialog-actions">
          <button
            type="button"
            className="btn btn-quiet"
            onClick={onCancel}
            disabled={pending}
            ref={cancelRef}
          >
            Cancel
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={pending}>
            {pending ? "Deleting…" : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
