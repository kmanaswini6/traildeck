import { ArrowLeft, Compass } from "../components/icons.jsx";
import { Link } from "react-router-dom";
import { useAuth } from "../auth.jsx";

export default function NotFoundPage() {
  const { user } = useAuth();
  const isLawyer = user?.role === "LAWYER";

  return (
    <main className="app-shell narrow-shell" id="main-content">
      <div className="status-panel status-panel-empty not-found-panel">
        <span className="status-panel-icon" aria-hidden="true"><Compass /></span>
        <div>
          <p className="eyebrow">Page not found</p>
          <h1 className="page-title">This page is not part of your workspace.</h1>
          <p>The address may be incorrect, or the page may have moved.</p>
        </div>
        <div className="status-panel-actions">
          <Link to="/" className="btn btn-primary">
            <ArrowLeft aria-hidden="true" />
            Back to overview
          </Link>
          {isLawyer ? <Link to="/cases" className="btn btn-quiet">View cases</Link> : null}
        </div>
      </div>
    </main>
  );
}
