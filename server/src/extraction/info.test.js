import { describe, expect, it } from "vitest";
import {
  extractStructuredInfo,
  getStructuredInfoForDocument,
  CASE_FIELDS,
} from "./info.js";

const DOC_ID = "22222222-2222-4222-8222-222222222222";

const sampleText = `LEGAL SERVICES AGREEMENT
Case No. ACME-2026-001
This Agreement is dated March 3, 2026 between Plaintiff: Jane Doe and Defendant: Acme Corporation.
The Supreme Court of New York shall have jurisdiction over disputes.
The total amount of $12,500.00 is due by 2026-04-15.
The parties must comply with the confidentiality obligations in this Agreement.
`;

describe("heuristic structured extraction", () => {
  it("extracts grounded fields with excerpts and confidence", () => {
    const result = extractStructuredInfo(DOC_ID, sampleText, DOC_ID);
    expect(result.success).toBe(true);
    expect(result.error).toBeNull();

    const fields = result.extraction.extractedFields;
    expect(fields.length).toBeGreaterThan(0);

    const byName = (name) => fields.filter((field) => field.fieldName === name);
    expect(byName("documentType")[0]?.value).toMatch(/agreement/i);
    expect(byName("caseNumbers").some((field) => /ACME-2026-001/.test(field.value))).toBe(true);
    expect(byName("partiesInvolved").some((field) => /jane doe/i.test(field.value))).toBe(true);
    expect(byName("courtsOrAuthorities").some((field) => /supreme/i.test(field.value))).toBe(true);
    expect(byName("importantDates").some((field) => /2026-04-15/.test(field.value))).toBe(true);
    expect(byName("monetaryAmounts").some((field) => /\$12,500\.00/.test(field.value))).toBe(true);
    expect(byName("importantClauses").length).toBeGreaterThan(0);

    for (const field of fields) {
      expect(CASE_FIELDS).toContain(field.fieldName);
      expect(field.sourceDocument).toBe(DOC_ID);
      expect(field.sourceExcerpt.length).toBeGreaterThan(0);
      expect(field.confidence).toBeGreaterThanOrEqual(0);
      expect(field.confidence).toBeLessThanOrEqual(100);
    }

    expect(result.extraction.extractionMethod).toBe("heuristic");
    expect(typeof result.extraction.extractedAt).toBe("string");
  });

  it("is deterministic across repeated runs (regex state is reset)", () => {
    const first = extractStructuredInfo(DOC_ID, sampleText, DOC_ID);
    const second = extractStructuredInfo(DOC_ID, sampleText, DOC_ID);
    expect(second.extraction.extractedFields.length).toBe(
      first.extraction.extractedFields.length
    );
    expect(second.extraction.extractedFields.map((f) => f.fieldName)).toEqual(
      first.extraction.extractedFields.map((f) => f.fieldName)
    );
  });

  it("returns NO_TEXT for empty input instead of inventing values", () => {
    const result = extractStructuredInfo(DOC_ID, "   ", DOC_ID);
    expect(result.success).toBe(false);
    expect(result.error).toBe("NO_TEXT");
    expect(result.extraction.extractedFields).toEqual([]);
  });

  it("returns an empty, clearly-noted result when nothing matches", () => {
    const result = extractStructuredInfo(DOC_ID, "lorem ipsum dolor sit amet", DOC_ID);
    expect(result.success).toBe(true);
    expect(result.extraction.extractedFields).toEqual([]);
    expect(result.extraction.notes).toMatch(/no case-related fields/i);
  });

  it("reads text stored as an object on the document record", () => {
    const result = getStructuredInfoForDocument({
      id: DOC_ID,
      extractedText: { text: sampleText },
    });
    expect(result.success).toBe(true);
    expect(result.extraction.extractionMethod).toBe("heuristic");
  });

  it("reports missing extracted text", () => {
    const result = getStructuredInfoForDocument({ id: DOC_ID, extractedText: null });
    expect(result.success).toBe(false);
    expect(result.error).toBe("NO_EXTRACTED_TEXT");
  });
});
