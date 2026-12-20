import { Link } from "react-router-dom";
import { ArrowUpRight } from "../../components/icons.jsx";

export default function LandingHeader() {
  return (
    <header className="landing-header">
      <div className="landing-container landing-header-inner">
        <Link to="/welcome" className="landing-brand" aria-label="TrailDeck home">
          <img className="landing-brand-mark brand-logo-img" src="/logo.svg" alt="" aria-hidden="true" />
          <span className="landing-brand-name">TrailDeck</span>
        </Link>

        <nav className="landing-nav" aria-label="Landing page sections">
          <a href="#features">Features</a>
          <a href="#workflow">Workflow</a>
          <a href="#benefits">For advocates</a>
        </nav>

        <div className="landing-header-actions">
          <Link to="/login?role=lawyer" className="landing-btn landing-btn-ghost">Lawyer Login</Link>
          <Link to="/login?role=client" className="landing-btn landing-btn-ghost">Client Login</Link>
          <Link to="/register" className="landing-btn landing-btn-small">
            Get started
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}
