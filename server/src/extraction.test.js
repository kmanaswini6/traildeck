import { describe, expect, it } from "vitest";
import { extractText, isLikelyScanned, formatExtractionResult } from "./extraction.js";

function buildPdf(text) {
  const content = `BT /F1 18 Tf 20 100 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

describe("document text extraction", () => {
  it("extracts plain text from a buffer", async () => {
    const result = await extractText(Buffer.from("Hello TrailDeck"), "text/plain", 15);
    expect(result.success).toBe(true);
    expect(result.text).toBe("Hello TrailDeck");
  });

  it("extracts embedded text from a text-based PDF", async () => {
    const pdf = buildPdf("Hello TrailDeck PDF");
    const result = await extractText(pdf, "application/pdf", pdf.length);
    expect(result.success).toBe(true);
    expect(result.text).toMatch(/Hello TrailDeck PDF/);
  });

  it("rejects empty files", async () => {
    const result = await extractText(Buffer.alloc(0), "text/plain", 0);
    expect(result.success).toBe(false);
    expect(result.error).toBe("EMPTY_FILE");
  });

  it("rejects unsupported formats without pretending to read them", async () => {
    const result = await extractText(Buffer.from("data"), "image/png", 4);
    expect(result.success).toBe(false);
    expect(result.error).toBe("UNSUPPORTED_FORMAT");
  });

  it("rejects oversized files before parsing", async () => {
    const result = await extractText(
      Buffer.from("x"),
      "application/pdf",
      10 * 1024 * 1024 + 1
    );
    expect(result.success).toBe(false);
    expect(result.error).toBe("FILE_TOO_LARGE");
  });

  it("reports corrupted PDFs as extraction failures", async () => {
    const result = await extractText(
      Buffer.from("%PDF-1.4 not really a pdf"),
      "application/pdf",
      24
    );
    expect(result.success).toBe(false);
    expect(result.error).toBe("EXTRACTION_FAILED");
  });

  it("reports an OCR requirement for PDFs without a text layer", async () => {
    const pdf = buildPdf("");
    const result = await extractText(pdf, "application/pdf", pdf.length);
    expect(result.success).toBe(false);
    expect(result.error).toBe("NO_TEXT_FOUND");
    expect(result.message).toMatch(/OCR/i);
  });

  it("formats success and failure for persistence", () => {
    expect(formatExtractionResult({ success: true, text: "abc" })).toEqual({
      extractedText: "abc",
      error: null,
      failureCount: 0,
    });
    expect(formatExtractionResult({ success: false, error: "NO_TEXT_FOUND" })).toEqual({
      extractedText: null,
      error: "NO_TEXT_FOUND",
      failureCount: 1,
    });
  });

  it("flags empty text as likely scanned", () => {
    expect(isLikelyScanned("")).toBe(true);
    expect(isLikelyScanned("Short")).toBe(true);
    expect(
      isLikelyScanned(
        "This is a normal paragraph of readable legal text with plenty of words."
      )
    ).toBe(false);
  });
});
