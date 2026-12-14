import { Link } from "react-router-dom";
import { ArrowRight, ShieldCheck } from "../../components/icons.jsx";
import ProductPreview from "./ProductPreview.jsx";

export default function LandingHero() {
  return (
    <section className="landing-hero" aria-labelledby="landing-hero-title">
      <div className="landing-hero-orbit landing-hero-orbit-one" aria-hidden="true" />
      <div className="landing-hero-orbit landing-hero-orbit-two" aria-hidden="true" />
      <div className="landing-hero-rule" aria-hidden="true" />

      <div className="landing-container landing-hero-grid">
        <div className="landing-hero-copy">
          <p className="landing-eyebrow landing-eyebrow-light">
            A workspace for serious casework
          </p>
          <h1 id="landing-hero-title" className="landing-hero-title">
            Every matter.<br />
            Every document.<br />
            <em>One clear record.</em>
          </h1>
          <p className="landing-hero-description">
            TrailDeck brings client records, case details, and document intelligence
            into one calm workspace—so advocates can see what matters and trace
            every fact back to its source.
          </p>
          <div className="landing-hero-actions">
            <Link to="/login?role=lawyer" className="landing-btn landing-btn-light">
              Lawyer Login
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link to="/login?role=client" className="landing-btn landing-btn-outline-light">
              Client Login
            </Link>
            <Link to="/register" className="landing-btn landing-btn-outline-light">
              Get started as a lawyer
            </Link>
          </div>
          <p className="landing-hero-note">
            <ShieldCheck aria-hidden="true" />
            Lawyer workspaces are private and role-isolated. Client portal accounts are
            created by invitation from your lawyer.
          </p>
        </div>

        <div className="landing-hero-visual" data-reveal>
          <ProductPreview />
        </div>
      </div>
    </section>
  );
}
