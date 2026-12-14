import { Link } from "react-router-dom";
import {
  ArrowRight,
  Briefcase,
  FileSearch,
  FileText,
  Link2,
  ShieldCheck,
  Sparkles,
  Users,
} from "../../components/icons.jsx";

const FEATURES = [
  {
    icon: Users,
    title: "Clients",
    body: "Keep contact records and the matters attached to each client in one place.",
    detail: "Client profiles · Case history",
  },
  {
    icon: Briefcase,
    title: "Cases",
    body: "Track case numbers, status, court, type, and opposing party without leaving the workspace.",
    detail: "Matter records · Clear status",
  },
  {
    icon: FileText,
    title: "Documents",
    body: "Upload PDF and TXT files, follow processing, retry failures, and download originals.",
    detail: "Private storage · Processing states",
  },
  {
    icon: Sparkles,
    title: "Document Intelligence",
    body: "Review extracted fields, source excerpts, AI summaries, and the facts assembled across a case.",
    detail: "Provenance · Search · Review",
  },
];

const WORKFLOW = [
  {
    title: "Add a client",
    body: "Create the relationship record first.",
  },
  {
    title: "Open a case",
    body: "Attach the matter and its core details.",
  },
  {
    title: "Upload documents",
    body: "Store the source files and extract text.",
  },
  {
    title: "Review intelligence",
    body: "Move from a fact back to its source.",
  },
];

const BENEFITS = [
  {
    icon: Link2,
    title: "Source-linked facts",
    body: "Extracted values and dates keep their source excerpt, so a claim can be checked against the document.",
  },
  {
    icon: FileSearch,
    title: "Search that starts with the record",
    body: "Search filenames, extracted text, and AI summaries across your own matters with filters that narrow the view.",
  },
  {
    icon: ShieldCheck,
    title: "Separation by design",
    body: "Lawyer and client experiences stay distinct, and lawyer workspaces are isolated from one another.",
  },
  {
    icon: Sparkles,
    title: "Interpretation, labelled",
    body: "AI summaries are presented as interpretations—never mixed with text taken directly from a document.",
  },
];

export function FeatureSection() {
  return (
    <section className="landing-section landing-features" id="features" aria-labelledby="features-title">
      <div className="landing-container">
        <div className="landing-section-head" data-reveal>
          <div>
            <p className="landing-eyebrow">Built around the file</p>
            <h2 id="features-title" className="landing-section-title">
              The tools a matter actually needs.
            </h2>
          </div>
          <p className="landing-section-intro">
            Four connected areas, designed to keep the record readable from first contact
            through document review.
          </p>
        </div>

        <div className="landing-feature-grid">
          {FEATURES.map(({ icon: Icon, title, body, detail }) => (
            <article className="landing-feature-card" key={title} data-reveal>
              <span className="landing-feature-icon" aria-hidden="true"><Icon /></span>
              <h3>{title}</h3>
              <p>{body}</p>
              <span className="landing-feature-detail">{detail}</span>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function WorkflowSection() {
  return (
    <section className="landing-section landing-workflow" id="workflow" aria-labelledby="workflow-title">
      <div className="landing-container">
        <div className="landing-section-head landing-section-head-light" data-reveal>
          <div>
            <p className="landing-eyebrow landing-eyebrow-light">How it fits together</p>
            <h2 id="workflow-title" className="landing-section-title">
              From client record to considered review.
            </h2>
          </div>
          <p className="landing-section-intro">
            A deliberate sequence: establish the relationship, frame the matter,
            add the evidence, then study what the documents say.
          </p>
        </div>

        <ol className="landing-workflow-list">
          {WORKFLOW.map((step, index) => (
            <li className="landing-workflow-step" key={step.title} data-reveal>
              <span className="landing-step-number">{String(index + 1).padStart(2, "0")}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
              {index < WORKFLOW.length - 1 ? (
                <ArrowRight className="landing-step-arrow" aria-hidden="true" />
              ) : null}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function BenefitsSection() {
  return (
    <section className="landing-section landing-benefits" id="benefits" aria-labelledby="benefits-title">
      <div className="landing-container landing-benefits-grid">
        <div className="landing-benefits-copy" data-reveal>
          <p className="landing-eyebrow">For advocates</p>
          <h2 id="benefits-title" className="landing-section-title">
            Judgment stays with the lawyer.
          </h2>
          <p className="landing-section-intro">
            TrailDeck organizes the record and marks the difference between a source
            and an interpretation. It does not decide what a fact means.
          </p>
          <Link className="landing-text-link" to="/login">
            Enter the workspace <ArrowRight aria-hidden="true" />
          </Link>
        </div>

        <div className="landing-benefit-list">
          {BENEFITS.map(({ icon: Icon, title, body }) => (
            <article className="landing-benefit-card" key={title} data-reveal>
              <span className="landing-benefit-icon" aria-hidden="true"><Icon /></span>
              <div>
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
