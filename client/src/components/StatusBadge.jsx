const STATUS_LABELS = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  CLOSED: "Closed",
  PENDING: "Pending",
  PROCESSING: "Processing",
  COMPLETED: "Completed",
  FAILED: "Failed",
};

export default function StatusBadge({ status, subtle = false }) {
  const normalized = String(status || "").toUpperCase();
  const label =
    STATUS_LABELS[normalized] ||
    String(status || "Unknown")
      .toLowerCase()
      .replaceAll("_", " ")
      .replace(/^\w/, (letter) => letter.toUpperCase());

  return (
    <span
      className={`status-badge status-${normalized.toLowerCase()}${
        subtle ? " status-badge-subtle" : ""
      }`}
    >
      {label}
    </span>
  );
}
