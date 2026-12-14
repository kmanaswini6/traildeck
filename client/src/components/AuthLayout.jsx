import { Link } from "react-router-dom";
import { FileSearch, LockKeyhole, Users } from "../components/icons.jsx";

export default function AuthLayout({ children }) {
  return (
    <main className="auth-shell">
      <section className="auth-brand-panel" aria-label="About TrailDeck">
        <Link to="/welcome" className="auth-brand" aria-label="TrailDeck home">
          <span className="brand-mark brand-mark-inverse" aria-hidden="true">
            T
          </span>
          <span className="auth-brand-name">TrailDeck</span>
        </Link>

        <div className="auth-brand-copy">
          <p className="eyebrow eyebrow-inverse">Legal case workspace</p>
          <p className="auth-brand-title">A calmer way to run your practice.</p>
          <p>
            Client relationships, matter records, and document intelligence in
            one considered workspace.
          </p>
        </div>

        <ul className="auth-points" aria-label="Workspace capabilities">
          <li>
            <Users aria-hidden="true" />
            <span>One record for every client and matter</span>
          </li>
          <li>
            <FileSearch aria-hidden="true" />
            <span>Searchable facts drawn from your documents</span>
          </li>
          <li>
            <LockKeyhole aria-hidden="true" />
            <span>Private, lawyer-isolated workspaces</span>
          </li>
        </ul>

        <p className="auth-copyright">TrailDeck · Legal work, considered.</p>
      </section>

      <section className="auth-content">{children}</section>
    </main>
  );
}
