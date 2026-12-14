import { describe, expect, it } from "vitest";
import { DOCUMENT_SELECT } from "./documents.js";

// Regression (semantic-search diagnosis): the document list/detail payloads
// must expose indexing state so the UI can show whether a document is
// searchable and offer indexing for NOT_INDEXED documents. Without these
// fields the UI had no way to surface or trigger indexing.
describe("DOCUMENT_SELECT", () => {
  it("includes semantic indexing state", () => {
    expect(DOCUMENT_SELECT.indexStatus).toBe(true);
    expect(DOCUMENT_SELECT.indexedAt).toBe(true);
  });
});
