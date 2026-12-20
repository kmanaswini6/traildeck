import { Link } from "react-router-dom";
import { ArrowRight } from "../../components/icons.jsx";

const COPYRIGHT_YEAR = new Date().getFullYear();

export function ClosingCTA() {
  return (
    <section className="landing-closing" aria-labelledby="closing-title">
      <div className="landing-container landing-closing-inner" data-reveal>
        <div>
          <p className="landing-eyebrow landing-eyebrow-light">A clearer way forward</p>
          <h2 id="closing-title">Bring order to the record.</h2>
          <p>
            Keep the client, the matter, and the evidence connected—with the source
            always within reach.
          </p>
        </div>
        <div className="landing-closing-actions">
          <Link to="/login?role=lawyer" className="landing-btn landing-btn-light">
            Lawyer Login
            <ArrowRight aria-hidden="true" />
          </Link>
          <Link to="/login?role=client" className="landing-btn landing-btn-outline-light">
            Client Login
          </Link>
        </div>
      </div>
    </section>
  );
}

export function LandingFooter() {
  return (
    <footer className="landing-footer">
      <div className="landing-container landing-footer-grid">
        <div>
          <Link to="/welcome" className="landing-brand" aria-label="TrailDeck home">
            <img className="landing-brand-mark brand-logo-img" src="/logo.svg" alt="" aria-hidden="true" />
            <span className="landing-brand-name">TrailDeck</span>
          </Link>
          <p>Legal case and document workspace.</p>
        </div>
        <nav aria-label="Footer navigation">
          <a href="#features">Features</a>
          <a href="#workflow">Workflow</a>
          <a href="#benefits">For advocates</a>
        </nav>
        <nav aria-label="Account navigation">
          <Link to="/login?role=lawyer">Lawyer Login</Link>
          <Link to="/login?role=client">Client Login</Link>
          <Link to="/register">Lawyer registration</Link>
          <Link to="/privacy">Privacy Policy (draft)</Link>
          <Link to="/terms">Terms of Service (draft)</Link>
        </nav>
      </div>
      <div className="landing-container landing-footer-bottom">
        <span>© {COPYRIGHT_YEAR} TrailDeck</span>
        <span>Legal work, considered.</span>
      </div>
    </footer>
  );
}
