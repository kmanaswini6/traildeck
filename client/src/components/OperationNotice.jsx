import { CheckCircle2, X } from "../components/icons.jsx";
import { useLocation, useNavigate } from "react-router-dom";

export default function OperationNotice({ message = "", onDismiss }) {
  const location = useLocation();
  const navigate = useNavigate();
  const routeMessage = location.state?.notice || "";
  const visibleMessage = message || routeMessage;

  if (!visibleMessage) return null;

  function dismiss() {
    if (message && onDismiss) onDismiss();
    if (routeMessage) {
      navigate(`${location.pathname}${location.search}${location.hash}`, {
        replace: true,
        state: null,
      });
    }
  }

  return (
    <div className="inline-alert inline-alert-success operation-notice" role="status">
      <CheckCircle2 aria-hidden="true" />
      <p>{visibleMessage}</p>
      <button
        type="button"
        className="inline-alert-dismiss"
        onClick={dismiss}
        aria-label="Dismiss notification"
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
