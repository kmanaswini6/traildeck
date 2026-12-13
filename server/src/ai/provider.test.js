import { describe, expect, it } from "vitest";
import {
  buildSummaryPrompt,
  FallbackProvider,
  GeminiProvider,
  validateSummary,
} from "./provider.js";

describe("summary prompt", () => {
  it("embeds document text and treats it as untrusted data", () => {
    const prompt = buildSummaryPrompt({
      originalName: "agreement.txt",
      text: "The parties agree to arbitrate.",
    });
    expect(prompt).toContain("agreement.txt");
    expect(prompt).toContain("The parties agree to arbitrate.");
    expect(prompt).toMatch(/untrusted data/i);
    expect(prompt).not.toContain("{{documentText}}");
  });

  it("does not recursively substitute placeholders found in document text", () => {
    const prompt = buildSummaryPrompt({
      originalName: "x.txt",
      text: "{{originalName}} {{documentText}}",
    });
    expect(prompt.match(/Document name: x\.txt/g)).toHaveLength(1);
    expect(prompt).toContain("{{originalName}} {{documentText}}");
  });
});

describe("summary validation", () => {
  it("accepts and trims a well-formed summary", () => {
    const result = validateSummary({
      shortSummary: "  A short summary.  ",
      importantFacts: [" Fact one ", "", 42],
      importantDates: ["2026-01-01"],
      partiesAndEntities: ["Acme"],
      keyObligationsOrEvents: ["Pay by Friday"],
    });
    expect(result.valid).toBe(true);
    expect(result.data.shortSummary).toBe("A short summary.");
    expect(result.data.importantFacts).toEqual(["Fact one"]);
    expect(result.data.importantDates).toEqual(["2026-01-01"]);
  });

  it("rejects output with the wrong types", () => {
    const result = validateSummary({ shortSummary: 42, importantFacts: "nope" });
    expect(result.valid).toBe(false);
    expect(result.error).toBe("SCHEMA_VALIDATION");
  });

  it("rejects empty output instead of persisting a hollow summary", () => {
    const result = validateSummary({});
    expect(result.valid).toBe(false);
    expect(result.error).toBe("EMPTY_SUMMARY");
  });
});

describe("provider behaviour", () => {
  it("reports NOT_CONFIGURED when no API key is present", () => {
    const provider = new FallbackProvider();
    expect(provider.generateContent()).toMatchObject({
      success: false,
      error: "NOT_CONFIGURED",
    });
  });

  it("refuses to call the API without a key", async () => {
    const provider = new GeminiProvider({});
    await expect(provider.generateContent([])).rejects.toThrow(/not configured/i);
  });

  it("parses JSON inside code fences", () => {
    const provider = Object.create(GeminiProvider.prototype);
    const parsed = provider.parseResponse(
      '```json\n{"shortSummary":"ok","importantFacts":["a"]}\n```'
    );
    expect(parsed.success).toBe(true);
    expect(parsed.data.shortSummary).toBe("ok");
  });

  it("parses JSON with nested object values", () => {
    const provider = Object.create(GeminiProvider.prototype);
    const parsed = provider.parseResponse('{"shortSummary":"ok","meta":{"x":1}}');
    expect(parsed.success).toBe(true);
  });

  it("reports malformed and empty responses", () => {
    const provider = Object.create(GeminiProvider.prototype);
    expect(provider.parseResponse("not json")).toMatchObject({
      success: false,
      error: "MALFORMED_RESPONSE",
    });
    expect(provider.parseResponse("")).toMatchObject({
      success: false,
      error: "EMPTY_RESPONSE",
    });
  });
});
