import { useEffect } from "react";
import LandingHeader from "../components/landing/LandingHeader.jsx";
import LandingHero from "../components/landing/LandingHero.jsx";
import {
  BenefitsSection,
  FeatureSection,
  WorkflowSection,
} from "../components/landing/FeatureSections.jsx";
import { ClosingCTA, LandingFooter } from "../components/landing/LandingFooter.jsx";

function useScrollReveal() {
  useEffect(() => {
    document.documentElement.classList.add("js-reveal-armed");
    const nodes = Array.from(document.querySelectorAll(".landing-page [data-reveal]"));
    const reveal = (node) => node.classList.add("is-visible");

    if (
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      nodes.forEach(reveal);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          reveal(entry.target);
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );

    nodes.forEach((node) => observer.observe(node));
    return () => {
      observer.disconnect();
      document.documentElement.classList.remove("js-reveal-armed");
    };
  }, []);
}

export default function LandingPage() {
  useScrollReveal();

  return (
    <div className="landing-page">
      <a className="landing-skip-link" href="#landing-main">Skip to content</a>
      <LandingHeader />
      <main id="landing-main">
        <LandingHero />
        <FeatureSection />
        <WorkflowSection />
        <BenefitsSection />
        <section className="landing-section" aria-labelledby="faq-title">
          <div className="landing-container">
            <p className="landing-eyebrow">Questions</p>
            <h2 id="faq-title" className="landing-section-title">Frequently asked questions</h2>
            <div className="landing-faq">
              <details>
                <summary>Who can create an account?</summary>
                <p>
                  Lawyers self-register. Client portal accounts are created only by a
                  lawyer&apos;s invitation — clients never register themselves, and a
                  client login cannot be used on the lawyer side (or vice versa).
                </p>
              </details>
              <details>
                <summary>What does the AI do — and not do?</summary>
                <p>
                  TrailDeck extracts document text, indexes it for semantic search, and
                  answers case questions strictly from your indexed documents with
                  citations. If the evidence doesn&apos;t answer a question, it says so
                  instead of guessing. It does not provide legal advice.
                </p>
              </details>
              <details>
                <summary>What can my client see in the portal?</summary>
                <p>
                  Only their own cases, scheduled hearings (date, court, purpose), and
                  documents you explicitly choose to share. Notes, AI summaries,
                  extracted text, and unshared documents are never exposed.
                </p>
              </details>
              <details>
                <summary>How are documents stored?</summary>
                <p>
                  Files go directly to a private storage bucket via short-lived signed
                  URLs. The server verifies file contents before registering a document,
                  and downloads are authorized per document.
                </p>
              </details>
            </div>
          </div>
        </section>
        <ClosingCTA />
      </main>
      <LandingFooter />
    </div>
  );
}
