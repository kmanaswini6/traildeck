import { describe, expect, it } from "vitest";
import {
  classifyDocument,
  computeMissingDocuments,
  expectedCategoriesForCase,
  POTENTIALLY_MISSING_LABEL,
} from "./missingDocuments.js";

const doc = (overrides = {}) => ({
  originalName: "file.pdf",
  mimeType: "application/pdf",
  structured: null,
  ...overrides,
});

const withType = (label) => ({
  extractedFields: [{ fieldName: "documentType", value: label, confidence: 80 }],
});

describe("classifyDocument", () => {
  it("classifies by extracted documentType label first", () => {
    expect(classifyDocument(doc({ structured: withType("Contract") }))).toBe("agreement");
    expect(classifyDocument(doc({ structured: withType("Lease") }))).toBe("agreement");
    expect(classifyDocument(doc({ structured: withType("Complaint") }))).toBe("court_filing");
    expect(classifyDocument(doc({ structured: withType("Affidavit") }))).toBe("court_filing");
    expect(classifyDocument(doc({ structured: withType("Invoice") }))).toBe("invoice");
    expect(classifyDocument(doc({ structured: withType("Notice") }))).toBe("correspondence");
    expect(classifyDocument(doc({ structured: withType("Statement") }))).toBe("evidence");
  });

  it("falls back to filename keywords", () => {
    expect(classifyDocument(doc({ originalName: "passport-scan.pdf" }))).toBe("identity");
    expect(classifyDocument(doc({ originalName: "services-agreement-final.pdf" }))).toBe("agreement");
    expect(classifyDocument(doc({ originalName: "client-email-chain.txt" }))).toBe("correspondence");
  });

  it("falls back to image mime as evidence and null for unmatched", () => {
    expect(classifyDocument(doc({ mimeType: "image/jpeg" }))).toBe("evidence");
    expect(classifyDocument(doc({ originalName: "notes.txt", mimeType: "text/plain" }))).toBeNull();
    expect(classifyDocument(doc({ structured: withType("Certificate") }))).toBeNull();
  });
});

describe("expectedCategoriesForCase", () => {
  it("maps case types deterministically with a default fallback", () => {
    expect(expectedCategoriesForCase("Criminal")).toEqual(["court_filing", "evidence"]);
    expect(expectedCategoriesForCase("Family")).toEqual(["identity", "court_filing", "agreement"]);
    expect(expectedCategoriesForCase("Property")).toEqual(["agreement", "identity", "evidence"]);
    expect(expectedCategoriesForCase("Employment")).toEqual(["agreement", "correspondence"]);
    expect(expectedCategoriesForCase("Civil")).toEqual(["agreement", "court_filing"]);
    expect(expectedCategoriesForCase(null)).toEqual(["agreement", "court_filing"]);
    expect(expectedCategoriesForCase("Something Else")).toEqual(["agreement", "court_filing"]);
  });
});

describe("computeMissingDocuments", () => {
  const civilCase = { type: "Civil" };

  it("flags every expectation for a case with no documents", () => {
    const result = computeMissingDocuments(civilCase, []);
    expect(result.label).toBe(POTENTIALLY_MISSING_LABEL);
    expect(result.label).toBe("Potentially missing document based on configured expectations.");
    expect(result.missing.map((m) => m.category)).toEqual(["agreement", "court_filing"]);
    expect(result.expected.every((e) => !e.present)).toBe(true);
  });

  it("marks matched expectations present with document names", () => {
    const result = computeMissingDocuments(civilCase, [
      doc({ originalName: "contract.pdf", structured: withType("Contract") }),
      doc({ originalName: "complaint.pdf", structured: withType("Complaint") }),
    ]);

    expect(result.missing).toEqual([]);
    const agreement = result.expected.find((e) => e.category === "agreement");
    expect(agreement.present).toBe(true);
    expect(agreement.documentNames).toEqual(["contract.pdf"]);
  });

  it("excludes dismissed categories from missing but keeps them visible", () => {
    const result = computeMissingDocuments(civilCase, [], ["agreement"]);

    expect(result.missing.map((m) => m.category)).toEqual(["court_filing"]);
    const agreement = result.expected.find((e) => e.category === "agreement");
    expect(agreement.dismissed).toBe(true);
    expect(agreement.present).toBe(false);
  });

  it("never claims legal necessity in its wording", () => {
    const result = computeMissingDocuments(civilCase, []);
    const text = JSON.stringify(result).toLowerCase();
    expect(text).not.toContain("legally required");
    expect(text).not.toContain("definitely missing");
    expect(text).not.toContain("incomplete");
  });
});
