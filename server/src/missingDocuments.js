// Deterministic "potentially missing documents" expectations (Phase 5.3).
//
// This is an organizational aid, NOT legal advice: an expectation flagging
// a category as potentially missing never claims a document is legally
// required or that a case is legally incomplete. Rules are transparent
// keyword/category matching over data TrailDeck already has — the Phase 3
// extracted `documentType` label first, then filename keywords, then MIME
// type. No AI is involved in deciding what is expected or present.
// Confirmed uploads (matched documents, named explicitly) are always
// distinguished from inferred expectations.
//
// Wording contract: use POTENTIALLY_MISSING_LABEL verbatim in UI/API text.

export const POTENTIALLY_MISSING_LABEL =
  "Potentially missing document based on configured expectations.";

// Category taxonomy. `typeLabels` are Phase 3 extraction documentType
// values (see extraction/info.js DOCUMENT_TYPE_KEYWORDS); filenamePatterns
// are matched against the lowercased original filename.
export const DOCUMENT_CATEGORIES = [
  {
    key: "agreement",
    label: "Agreement / contract",
    typeLabels: ["Agreement", "Contract", "Lease", "Deed"],
    filenamePatterns: [/contract/, /agreement/, /lease/, /deed/, /engagement letter/],
  },
  {
    key: "court_filing",
    label: "Court filing",
    typeLabels: ["Complaint", "Petition", "Motion", "Brief", "Affidavit", "Summons", "Writ", "Order", "Judgment"],
    filenamePatterns: [/petition/, /complaint/, /plaint/, /motion/, /affidavit/, /pleading/, /summons/, /writ/, /judgment/, /court order/, /application/],
  },
  {
    key: "identity",
    label: "Identity document",
    typeLabels: [],
    filenamePatterns: [/passport/, /driver'?s licence/, /drivers license/, /identity/, /id card/, /aadhaar/, /pan card/, /birth certificate/],
  },
  {
    key: "invoice",
    label: "Invoice / payment record",
    typeLabels: ["Invoice", "Receipt"],
    filenamePatterns: [/invoice/, /receipt/, /payment/, /bill\b/],
  },
  {
    key: "correspondence",
    label: "Correspondence",
    typeLabels: ["Notice"],
    filenamePatterns: [/letter/, /correspondence/, /notice/, /email/],
  },
  {
    key: "evidence",
    label: "Evidence / exhibit",
    typeLabels: ["Statement"],
    filenamePatterns: [/evidence/, /exhibit/, /statement/, /witness/, /report/, /photo/],
  },
];

export const DOCUMENT_CATEGORY_KEYS = DOCUMENT_CATEGORIES.map((c) => c.key);

const CATEGORY_BY_KEY = new Map(DOCUMENT_CATEGORIES.map((c) => [c.key, c]));

// Configurable expectation rules keyed by case-type keywords. The first
// matching rule wins; DEFAULT_EXPECTED_CATEGORIES applies otherwise.
export const CASE_TYPE_EXPECTATIONS = [
  { pattern: /criminal|prosecution/, categories: ["court_filing", "evidence"] },
  { pattern: /family|marriage|divorce|custody|matrimonial/, categories: ["identity", "court_filing", "agreement"] },
  { pattern: /property|real estate|land|conveyanc/, categories: ["agreement", "identity", "evidence"] },
  { pattern: /employment|labou?r/, categories: ["agreement", "correspondence"] },
  { pattern: /civil|commercial|business|contract/, categories: ["agreement", "court_filing"] },
];

export const DEFAULT_EXPECTED_CATEGORIES = ["agreement", "court_filing"];

export function expectedCategoriesForCase(caseType) {
  const normalized = String(caseType || "").toLowerCase();
  for (const rule of CASE_TYPE_EXPECTATIONS) {
    if (rule.pattern.test(normalized)) {
      return [...rule.categories];
    }
  }
  return [...DEFAULT_EXPECTED_CATEGORIES];
}

function documentTypeLabel(document) {
  const fields = document?.structured?.extractedFields;
  if (!Array.isArray(fields)) return null;
  const field = fields.find((f) => f?.fieldName === "documentType" && f?.value);
  return field ? String(field.value) : null;
}

// Deterministic category for one uploaded document, or null when no rule
// matches (uncategorized documents simply never satisfy an expectation).
export function classifyDocument(document) {
  const label = documentTypeLabel(document);
  if (label) {
    const byLabel = DOCUMENT_CATEGORIES.find((c) => c.typeLabels.includes(label));
    if (byLabel) return byLabel.key;
  }

  const filename = String(document?.originalName || "").toLowerCase();
  if (filename) {
    for (const category of DOCUMENT_CATEGORIES) {
      if (category.filenamePatterns.some((pattern) => pattern.test(filename))) {
        return category.key;
      }
    }
  }

  if (String(document?.mimeType || "").startsWith("image/")) {
    return "evidence";
  }
  return null;
}

// Compare a case's uploaded documents against its configured expectations.
// `dismissedCategories` are lawyer acknowledgements (see MissingDocumentDismissal).
export function computeMissingDocuments(caseRecord, documents, dismissedCategories = []) {
  const dismissed = new Set(dismissedCategories);
  const presentByCategory = new Map();

  for (const document of documents) {
    const category = classifyDocument(document);
    if (!category) continue;
    if (!presentByCategory.has(category)) presentByCategory.set(category, []);
    presentByCategory.get(category).push(document.originalName);
  }

  const expected = expectedCategoriesForCase(caseRecord?.type).map((key) => {
    const category = CATEGORY_BY_KEY.get(key);
    const present = presentByCategory.has(key);
    return {
      category: key,
      label: category.label,
      present,
      documentNames: present ? presentByCategory.get(key) : [],
      dismissed: dismissed.has(key),
    };
  });

  const missing = expected.filter((entry) => !entry.present && !entry.dismissed);

  return {
    label: POTENTIALLY_MISSING_LABEL,
    expected,
    missing,
  };
}
