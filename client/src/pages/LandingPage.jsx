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
    return () => observer.disconnect();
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
        <ClosingCTA />
      </main>
      <LandingFooter />
    </div>
  );
}
