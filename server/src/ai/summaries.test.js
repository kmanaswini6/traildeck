import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../prisma.js", () => ({
  prisma: {
    document: { findFirst: vi.fn(), update: vi.fn() },
    case: { findFirst: vi.fn() },
  },
}));

vi.mock("../documentProcessor.js", () => ({
  processDocument: vi.fn(),
}));

vi.mock("./provider.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, createProvider: vi.fn() };
});

import { prisma } from "../prisma.js";
import { processDocument } from "../documentProcessor.js";
import { createProvider } from "./provider.js";
import { getSummary, startSummaryProcessing } from "./summaries.js";

const documentId = "22222222-2222-4222-8222-222222222222";
const caseId = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  prisma.case.findFirst.mockResolvedValue({ id: caseId });
  prisma.document.update.mockResolvedValue({});
});

describe("AI summary generation", () => {
  it("sends the extracted document text and persists validated output", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      extractedText: "The parties agree to pay $100 by Friday.",
      status: "COMPLETED",
    });
    const generateContent = vi.fn().mockResolvedValue({
      success: true,
      data: {
        shortSummary: "A payment obligation.",
        importantFacts: ["Payment of $100 is due Friday."],
        importantDates: ["Friday"],
      },
    });
    createProvider.mockReturnValue({ generateContent });

    const result = await startSummaryProcessing(documentId, "lawyer-a", caseId);

    expect(result.success).toBe(true);
    const sentPrompt = generateContent.mock.calls[0][0][0].content;
    expect(sentPrompt).toContain("The parties agree to pay $100 by Friday.");

    expect(prisma.document.update).toHaveBeenCalledWith({
      where: { id: documentId },
      data: {
        aiSummary: expect.objectContaining({
          shortSummary: "A payment obligation.",
          sourceDocument: documentId,
        }),
      },
    });
  });

  it("returns NOT_CONFIGURED when no provider is configured", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      extractedText: "Some text.",
      status: "COMPLETED",
    });
    createProvider.mockReturnValue({
      generateContent: vi.fn().mockResolvedValue({
        success: false,
        error: "NOT_CONFIGURED",
        message: "Set GEMINI_API_KEY.",
      }),
    });

    const result = await startSummaryProcessing(documentId, "lawyer-a", caseId);
    expect(result).toMatchObject({ success: false, error: "NOT_CONFIGURED" });
    expect(prisma.document.update).not.toHaveBeenCalled();
  });

  it("does not persist malformed provider output", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      extractedText: "Some text.",
      status: "COMPLETED",
    });
    createProvider.mockReturnValue({
      generateContent: vi.fn().mockResolvedValue({
        success: false,
        error: "MALFORMED_RESPONSE",
        message: "Not JSON.",
      }),
    });

    const result = await startSummaryProcessing(documentId, "lawyer-a", caseId);
    expect(result).toMatchObject({ success: false, error: "MALFORMED_RESPONSE" });
    expect(prisma.document.update).not.toHaveBeenCalled();
  });

  it("rejects empty validated output", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      extractedText: "Some text.",
      status: "COMPLETED",
    });
    createProvider.mockReturnValue({
      generateContent: vi.fn().mockResolvedValue({ success: true, data: {} }),
    });

    const result = await startSummaryProcessing(documentId, "lawyer-a", caseId);
    expect(result).toMatchObject({ success: false, error: "EMPTY_SUMMARY" });
    expect(prisma.document.update).not.toHaveBeenCalled();
  });

  it("processes a document first when no extracted text exists", async () => {
    prisma.document.findFirst
      .mockResolvedValueOnce({
        id: documentId,
        caseId,
        originalName: "agreement.txt",
        extractedText: null,
        status: "PENDING",
      })
      .mockResolvedValueOnce({ extractedText: "Recovered text." });
    processDocument.mockResolvedValue({ ok: true, status: "COMPLETED" });
    const generateContent = vi.fn().mockResolvedValue({
      success: true,
      data: { shortSummary: "Uses recovered text." },
    });
    createProvider.mockReturnValue({ generateContent });

    const result = await startSummaryProcessing(documentId, "lawyer-a", caseId);
    expect(result.success).toBe(true);
    expect(processDocument).toHaveBeenCalledWith(documentId, caseId);
    expect(generateContent.mock.calls[0][0][0].content).toContain("Recovered text.");
  });

  it("reports NOT_FOUND for another lawyer's document", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      extractedText: "text",
      status: "COMPLETED",
    });
    prisma.case.findFirst.mockResolvedValue(null);

    const result = await startSummaryProcessing(documentId, "lawyer-b", caseId);
    expect(result).toMatchObject({ success: false, error: "NOT_FOUND" });
  });
});

describe("AI summary retrieval", () => {
  it("returns the stored summary", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      aiSummary: { shortSummary: "Stored." },
      status: "COMPLETED",
      processedAt: new Date("2026-12-12T00:00:00.000Z"),
    });

    const result = await getSummary(documentId, "lawyer-a", caseId);
    expect(result.success).toBe(true);
    expect(result.data.shortSummary).toBe("Stored.");
  });

  it("reports NOT_PROCESSED when no summary exists", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      aiSummary: null,
      status: "COMPLETED",
      processedAt: null,
    });

    const result = await getSummary(documentId, "lawyer-a", caseId);
    expect(result).toMatchObject({ success: false, error: "NOT_PROCESSED" });
  });

  it("reports NOT_FOUND across lawyers", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      aiSummary: { shortSummary: "Stored." },
      status: "COMPLETED",
      processedAt: null,
    });
    prisma.case.findFirst.mockResolvedValue(null);

    const result = await getSummary(documentId, "lawyer-b", caseId);
    expect(result).toMatchObject({ success: false, error: "NOT_FOUND" });
  });
});
