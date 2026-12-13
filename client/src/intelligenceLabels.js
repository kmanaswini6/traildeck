const FIELD_LABELS = {
  documentType: "Document type",
  documentDate: "Document date",
  partiesInvolved: "Parties involved",
  caseNumbers: "Case numbers",
  courtsOrAuthorities: "Courts or authorities",
  importantDates: "Important dates",
  monetaryAmounts: "Monetary amounts",
  keyEvents: "Key events",
  importantClauses: "Important clauses",
};

export function formatFieldLabel(fieldName) {
  const name = String(fieldName || "").trim();
  if (!name) return "";
  if (FIELD_LABELS[name]) return FIELD_LABELS[name];
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

export function formatExtractedFact(fact) {
  const text = String(fact || "");
  const separatorIndex = text.indexOf(": ");
  if (separatorIndex <= 0) return text;

  const name = text.slice(0, separatorIndex);
  if (!/^[a-z][A-Za-z0-9]*$/.test(name) || !/[A-Z]/.test(name)) return text;
  return `${formatFieldLabel(name)}: ${text.slice(separatorIndex + 2)}`;
}

export function formatConflictDescription(flag) {
  const description = String(flag?.description || "");
  const name = String(flag?.fieldName || "");
  if (!name || !description.includes(name)) return description;
  return description.replaceAll(name, formatFieldLabel(name));
}
