import { z } from "zod";

// Structured extraction is deliberately heuristic and provider-independent.
// It never fabricates a value: a field is only emitted when a pattern matched
// text that is actually present in the document. Every field carries the
// verbatim excerpt it came from so a lawyer can verify it.

export const EXTRACTION_METHOD = "heuristic";
export const EXTRACTION_VERSION = "1.1";

const ExtractedFieldSchema = z.object({
  fieldName: z.string().min(1),
  value: z.string().min(1),
  confidence: z.number().int().min(0).max(100),
  sourceExcerpt: z.string().min(1),
  sourceDocument: z.string().uuid(),
});

const StructuredExtractionSchema = z.object({
  documentId: z.string().uuid(),
  extractedFields: z.array(ExtractedFieldSchema),
  extractionVersion: z.string(),
  extractionMethod: z.string(),
  extractedAt: z.string(),
  notes: z.string().optional(),
});

export const CASE_FIELDS = [
  "documentType",
  "documentDate",
  "partiesInvolved",
  "caseNumbers",
  "courtsOrAuthorities",
  "importantDates",
  "monetaryAmounts",
  "keyEvents",
  "importantClauses",
];

const MAX_FIELDS = 40;
const MAX_EXCERPT_LENGTH = 160;

const DOCUMENT_TYPE_KEYWORDS = [
  ["affidavit", "Affidavit"],
  ["agreement", "Agreement"],
  ["contract", "Contract"],
  ["complaint", "Complaint"],
  ["petition", "Petition"],
  ["motion", "Motion"],
  ["brief", "Brief"],
  ["summons", "Summons"],
  ["writ", "Writ"],
  ["deed", "Deed"],
  ["lease", "Lease"],
  ["invoice", "Invoice"],
  ["receipt", "Receipt"],
  ["notice", "Notice"],
  ["order", "Order"],
  ["judgment", "Judgment"],
  ["statement", "Statement"],
  ["certificate", "Certificate"],
];

const CASE_NUMBER_PATTERNS = [
  /\b[A-Z]{2,6}-\d{2,6}-\d{2,6}\b/g,
  /\b\d{2,4}-(?:CV|CR|CIV|CA|SC|MC|AP)-\d{2,6}\b/gi,
  /\b(?:case|docket|matter|file)\s*(?:no\.?|number|#)?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/.]{2,})/gi,
];

const PARTY_PATTERNS = [
  /\b(?:plaintiff|defendant|petitioner|respondent|appellant|appellee|claimant)\b\s*[:\-]\s*([A-Z][^\n.;]{1,80})/gi,
  /\b(?:Mr\.|Ms\.|Mrs\.|Dr\.)\s+[A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+)?/g,
];

const COURT_PATTERNS = [
  /\b(?:Supreme|High|District|County|Superior|Circuit|Federal|State|Municipal|Magistrate)\s+(?:Court|Tribunal)\b/gi,
  /\b(?:in\s+the\s+)?((?:[A-Z][A-Za-z.'-]+\s+){1,6}(?:Court|Tribunal|Commission|Authority|Board))\b/g,
];

const DATE_PATTERNS = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}\/\d{1,2}\/\d{4}\b/g,
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}\b/gi,
  /\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\b/gi,
];

const LABELED_DATE_PATTERN =
  /\b(?:dated|effective|signed|executed|due|deadline|hearing|filed)\b[^.\n]{0,30}?(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}|\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})/gi;

const MONETARY_PATTERNS = [
  /\$\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?/g,
  /\b\d{1,3}(?:,\d{3})+(?:\.\d{2})?\s*(?:USD|EUR|GBP)\b/gi,
];

const EVENT_KEYWORDS =
  /\b(?:filed|served|hearing|trial|decision|ordered|order|stipulation|settled|settlement|motion|appeal|dismissed|judgment)\b/i;
const CLAUSE_KEYWORDS =
  /\b(?:shall|must|agrees?\s+to|obligat(?:ed|ion)|required\s+to|provided\s+that|indemnif(?:y|ication)|liabilit(?:y|ies)|terminat(?:e|ion)|confidential(?:ity)?|deadline)\b/i;

function regexWithGlobalFlag(pattern) {
  if (pattern.flags.includes("g")) return new RegExp(pattern.source, pattern.flags);
  return new RegExp(pattern.source, `${pattern.flags}g`);
}

function findAll(text, pattern, limit = 20) {
  const matcher = regexWithGlobalFlag(pattern);
  const matches = [];
  for (const match of text.matchAll(matcher)) {
    matches.push(match);
    if (matches.length >= limit) break;
  }
  return matches;
}

function firstMatch(text, pattern) {
  const matcher = new RegExp(pattern.source, pattern.flags.replace("g", ""));
  return matcher.exec(text);
}

function excerptAround(text, index, matchLength) {
  const half = Math.floor(MAX_EXCERPT_LENGTH / 2);
  const start = Math.max(0, index - half);
  const end = Math.min(text.length, Math.max(index + matchLength, start + MAX_EXCERPT_LENGTH));
  const slice = text.slice(start, end).replace(/\s+/g, " ").trim();
  return slice.length > 0 ? slice : null;
}

function normalizeValue(value) {
  return String(value).replace(/\s+/g, " ").trim();
}

function splitSentences(text) {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => normalizeValue(sentence))
    .filter((sentence) => sentence.length >= 12 && sentence.length <= 400);
}

/**
 * Extract structured, case-related fields from a document's extracted text.
 * Heuristic only: values are grounded in matched source text.
 *
 * @param {string} documentId
 * @param {string} extractedText
 * @param {string} sourceDocId
 * @returns {{success: boolean, error: string|null, message: string, extraction: object}}
 */
export function extractStructuredInfo(documentId, extractedText, sourceDocId) {
  const emptyExtraction = {
    documentId,
    extractedFields: [],
    extractionVersion: EXTRACTION_VERSION,
    extractionMethod: EXTRACTION_METHOD,
    extractedAt: new Date().toISOString(),
    notes: "No extractable text was available.",
  };

  if (!extractedText || !String(extractedText).trim()) {
    return {
      success: false,
      error: "NO_TEXT",
      message: "No extracted text available for structured extraction.",
      extraction: emptyExtraction,
    };
  }

  try {
    const text = String(extractedText);
    const fields = [];
    const seen = new Set();

    const addField = (fieldName, rawValue, confidence, match) => {
      if (fields.length >= MAX_FIELDS) return;
      const value = normalizeValue(rawValue);
      if (!value) return;
      const dedupeKey = `${fieldName}:${value.toLowerCase()}`;
      if (seen.has(dedupeKey)) return;
      const excerpt =
        match && typeof match.index === "number"
          ? excerptAround(text, match.index, match[0].length)
          : null;
      if (!excerpt) return;
      seen.add(dedupeKey);
      fields.push({
        fieldName,
        value,
        confidence: Math.max(0, Math.min(100, Math.round(confidence))),
        sourceExcerpt: excerpt,
        sourceDocument: sourceDocId,
      });
    };

    // Document type: canonical label for the first recognised instrument.
    for (const [keyword, label] of DOCUMENT_TYPE_KEYWORDS) {
      const match = firstMatch(text, new RegExp(`\\b${keyword}\\b`, "i"));
      if (match) {
        addField("documentType", label, 80, match);
        break;
      }
    }

    // Case / docket numbers.
    for (const pattern of CASE_NUMBER_PATTERNS) {
      for (const match of findAll(text, pattern, 5)) {
        addField("caseNumbers", match[1] || match[0], 80, match);
      }
    }

    // Parties, keyed by their role label where possible.
    for (const match of findAll(text, PARTY_PATTERNS[0], 6)) {
      const role = normalizeValue(match[0].split(/[:\-]/)[0]);
      const name = match[1] ? normalizeValue(match[1]) : normalizeValue(match[0]);
      if (name.length >= 2) addField("partiesInvolved", `${name} (${role.toLowerCase()})`, 75, match);
    }
    for (const match of findAll(text, PARTY_PATTERNS[1], 4)) {
      addField("partiesInvolved", match[0], 55, match);
    }

    // Courts / authorities.
    for (const pattern of COURT_PATTERNS) {
      for (const match of findAll(text, pattern, 4)) {
        addField("courtsOrAuthorities", match[1] || match[0], 70, match);
      }
    }

    // Important dates: labelled dates are stronger evidence than bare dates.
    for (const match of findAll(text, LABELED_DATE_PATTERN, 6)) {
      addField("importantDates", match[1], 85, match);
    }
    for (const pattern of DATE_PATTERNS) {
      for (const match of findAll(text, pattern, 6)) {
        addField("importantDates", match[0], 60, match);
      }
    }
    const firstDate = fields.find((field) => field.fieldName === "importantDates");
    if (firstDate) {
      addField("documentDate", firstDate.value, firstDate.confidence, firstMatch(text, new RegExp(firstDate.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")));
    }

    // Monetary amounts.
    for (const pattern of MONETARY_PATTERNS) {
      for (const match of findAll(text, pattern, 5)) {
        addField("monetaryAmounts", match[0], 75, match);
      }
    }

    // Events and clauses are sentence-grounded so the excerpt is the sentence.
    let eventCount = 0;
    let clauseCount = 0;
    for (const sentence of splitSentences(text)) {
      const index = text.indexOf(sentence);
      const sentenceMatch = { 0: sentence, index };
      if (eventCount < 5 && EVENT_KEYWORDS.test(sentence)) {
        addField("keyEvents", sentence, 65, sentenceMatch);
        eventCount += 1;
      } else if (clauseCount < 5 && CLAUSE_KEYWORDS.test(sentence)) {
        addField("importantClauses", sentence, 65, sentenceMatch);
        clauseCount += 1;
      }
    }

    const extraction = {
      documentId,
      extractedFields: fields,
      extractionVersion: EXTRACTION_VERSION,
      extractionMethod: EXTRACTION_METHOD,
      extractedAt: new Date().toISOString(),
      notes:
        fields.length > 0
          ? "Heuristic extraction. Values are quoted from the document; verify before relying on them."
          : "No case-related fields were detected by the heuristic extractor.",
    };

    StructuredExtractionSchema.parse(extraction);

    return {
      success: true,
      error: null,
      message: "Structured extraction completed.",
      extraction,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof z.ZodError ? "SCHEMA_VALIDATION" : "EXTRACTION_ERROR",
      message: err instanceof Error ? err.message : "Unknown extraction error.",
      extraction: emptyExtraction,
    };
  }
}

/**
 * Run structured extraction for a document record.
 * @param {{id?: string, extractedText?: unknown}} document
 */
export function getStructuredInfoForDocument(document) {
  const rawText = document?.extractedText;
  const text = typeof rawText === "string" ? rawText : rawText?.text;
  if (!text) {
    return {
      success: false,
      error: "NO_EXTRACTED_TEXT",
      message: "Document has no extracted text. Process the document first.",
    };
  }
  return extractStructuredInfo(document.id || "", text, document.id || "");
}
