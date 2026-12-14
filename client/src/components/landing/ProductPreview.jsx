import {
  Briefcase,
  FileSearch,
  FileText,
  LayoutDashboard,
  Search,
  Sparkles,
  Users,
} from "../../components/icons.jsx";
import StatusBadge from "../StatusBadge.jsx";

const PREVIEW_NAV = [
  { label: "Overview", icon: LayoutDashboard, active: true },
  { label: "Clients", icon: Users },
  { label: "Cases", icon: Briefcase },
  { label: "Documents", icon: FileSearch },
];

const PREVIEW_STATS = [
  { label: "Cases", note: "Matters on record" },
  { label: "Clients", note: "Client relationships" },
  { label: "Documents", note: "Across your matters" },
  { label: "Intelligence", note: "Source-linked facts" },
];

export default function ProductPreview() {
  return (
    <div
      className="preview-frame"
      role="img"
      aria-label="Preview of the TrailDeck workspace with overview, clients, cases, documents, and case intelligence"
    >
      <div className="preview-bar">
        <span className="preview-bar-dots" aria-hidden="true">
          <i /><i /><i />
        </span>
        <span>TrailDeck workspace</span>
        <span className="preview-bar-tag">Preview</span>
      </div>

      <div className="preview-layout">
        <div className="preview-nav">
          <div className="preview-brand" aria-hidden="true">
            <span>T</span>
            <strong>TrailDeck</strong>
          </div>
          {PREVIEW_NAV.map(({ label, icon: Icon, active }) => (
            <div className={`preview-nav-item${active ? " is-active" : ""}`} key={label}>
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </div>
          ))}
        </div>

        <div className="preview-main">
          <div className="preview-main-head">
            <div>
              <span className="preview-kicker">Overview</span>
              <strong>Your practice at a glance</strong>
            </div>
            <StatusBadge status="OPEN" />
          </div>

          <div className="preview-stats">
            {PREVIEW_STATS.map((stat) => (
              <div className="preview-stat" key={stat.label}>
                <span>{stat.label}</span>
                <small>{stat.note}</small>
              </div>
            ))}
          </div>

          <div className="preview-panels">
            <section className="preview-panel">
              <div className="preview-panel-head">
                <strong>Recent cases</strong>
                <span>View all</span>
              </div>
              <div className="preview-case-row">
                <FileText aria-hidden="true" />
                <div>
                  <b>Case record</b>
                  <small>Case number · Client</small>
                </div>
                <StatusBadge status="OPEN" subtle />
              </div>
              <div className="preview-case-row">
                <FileText aria-hidden="true" />
                <div>
                  <b>Second matter</b>
                  <small>Case number · Client</small>
                </div>
                <StatusBadge status="IN_PROGRESS" subtle />
              </div>
            </section>

            <section className="preview-panel">
              <div className="preview-panel-head">
                <strong>Case intelligence</strong>
                <Sparkles aria-hidden="true" />
              </div>
              <div className="preview-insight">
                <span className="preview-origin preview-origin-document">
                  <FileText aria-hidden="true" /> From document
                </span>
                <p>Important dates and facts with source excerpts.</p>
              </div>
              <div className="preview-insight">
                <span className="preview-origin preview-origin-ai">
                  <Sparkles aria-hidden="true" /> AI interpretation
                </span>
                <p>Summaries clearly labelled for human review.</p>
              </div>
            </section>
          </div>

          <div className="preview-search" aria-hidden="true">
            <Search />
            <span>Search filenames, extracted text, and summaries</span>
            <b>Documents</b>
          </div>
        </div>
      </div>
    </div>
  );
}
