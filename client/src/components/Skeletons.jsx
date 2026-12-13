export function TableSkeleton({ rows = 3, columns = 4, label = "Loading" }) {
  return (
    <div
      className="skeleton-table"
      role="status"
      aria-live="polite"
      style={{ "--skeleton-columns": columns }}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, row) => (
        <div className="skeleton-row" key={row} aria-hidden="true">
          {Array.from({ length: columns }, (__, column) => (
            <span
              className={`skeleton skeleton-line${
                column === 0 ? " skeleton-line-strong" : ""
              }`}
              key={column}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton({ label = "Loading" }) {
  return (
    <div className="skeleton-page" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="skeleton-header" aria-hidden="true">
        <span className="skeleton skeleton-line skeleton-line-eyebrow" />
        <span className="skeleton skeleton-title" />
        <span className="skeleton skeleton-line skeleton-line-copy" />
      </div>
      <div className="skeleton-panel" aria-hidden="true">
        <span className="skeleton skeleton-line skeleton-line-strong" />
        <span className="skeleton skeleton-line" />
        <span className="skeleton skeleton-line" />
        <span className="skeleton skeleton-line skeleton-line-short" />
      </div>
    </div>
  );
}

export function DocumentListSkeleton({ rows = 3 }) {
  return (
    <div className="document-list-skeleton" role="status" aria-live="polite">
      <span className="sr-only">Loading documents</span>
      {Array.from({ length: rows }, (_, row) => (
        <div className="document-skeleton-row" key={row} aria-hidden="true">
          <span className="skeleton skeleton-icon" />
          <span className="skeleton-document-copy">
            <span className="skeleton skeleton-line skeleton-line-strong" />
            <span className="skeleton skeleton-line skeleton-line-short" />
          </span>
          <span className="skeleton skeleton-pill" />
        </div>
      ))}
    </div>
  );
}
