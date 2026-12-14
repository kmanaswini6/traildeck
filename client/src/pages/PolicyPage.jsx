import { Link } from "react-router-dom";

function PolicyShell({ title, children }) {
  return (
    <main className="app-shell" id="main-content">
      <header className="app-header">
        <div>
          <p className="eyebrow">Draft — for review</p>
          <h1 className="page-title">{title}</h1>
          <p className="page-subtitle">
            This is an unreviewed draft placeholder and does not constitute legal
            advice or an approved policy. It must be reviewed by qualified counsel
            before production use.
          </p>
        </div>
        <div className="header-actions">
          <Link to="/welcome" className="btn btn-quiet">Back to home</Link>
        </div>
      </header>
      <section className="panel">
        <div className="policy-body">{children}</div>
      </section>
    </main>
  );
}

export function PrivacyPage() {
  return (
    <PolicyShell title="Privacy Policy (draft)">
      <h2>What TrailDeck stores</h2>
      <p>
        Account details (name, email, hashed password), client and case records you
        enter, uploaded documents, extracted text, embeddings, hearings, chat
        history, and portal invitations. Draft — to be finalized before production.
      </p>
      <h2>How documents are processed</h2>
      <p>
        Document text is sent to the configured AI provider (Gemini) for summaries,
        embeddings, and grounded answers. On free tiers the provider may use data to
        improve its products; use paid keys for real matters. Draft — review provider
        terms before production.
      </p>
      <h2>Access control</h2>
      <p>
        Every record is scoped to its owning lawyer. Client portal accounts see only
        their own cases, scheduled hearing basics, and documents explicitly shared by
        their lawyer. Draft — review before production.
      </p>
    </PolicyShell>
  );
}

export function TermsPage() {
  return (
    <PolicyShell title="Terms of Service (draft)">
      <h2>Service</h2>
      <p>
        TrailDeck is a case-workflow and document-intelligence workspace. It is an
        organizational tool and does not provide legal advice. Draft — to be reviewed
        by qualified counsel before production.
      </p>
      <h2>Your responsibilities</h2>
      <p>
        You are responsible for the accuracy of records you enter, for verifying all
        AI-generated and extracted content against source documents, and for deciding
        which documents to share with clients. Draft — review before production.
      </p>
      <h2>Availability</h2>
      <p>
        The service is provided without guarantees of uninterrupted availability.
        Draft — review before production.
      </p>
    </PolicyShell>
  );
}
