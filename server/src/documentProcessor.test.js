import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./prisma.js", () => ({
  prisma: {
    document: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  },
}));

vi.mock("./storage.js", () => ({
  getObjectBuffer: vi.fn(),
}));

vi.mock("./indexing.js", () => ({
  isEmbeddingConfigured: vi.fn(() => false),
  indexDocument: vi.fn(),
}));

import { prisma } from "./prisma.js";
import { getObjectBuffer } from "./storage.js";
import { indexDocument, isEmbeddingConfigured } from "./indexing.js";
import { processDocument } from "./documentProcessor.js";

const documentId = "22222222-2222-4222-8222-222222222222";
const caseId = "11111111-1111-4111-8111-111111111111";

const baseDocument = {
  id: documentId,
  objectKey: "cases/case/doc.txt",
  mimeType: "text/plain",
  size: 120,
  status: "PENDING",
  failureCount: 0,
};

beforeEach(() => {
  vi.resetAllMocks();
  prisma.document.findFirst.mockResolvedValue(baseDocument);
  prisma.document.updateMany.mockResolvedValue({ count: 1 });
  prisma.document.update.mockImplementation(({ data }) =>
    Promise.resolve({ id: documentId, ...data })
  );
});

describe("processDocument", () => {
  it("extracts text, persists it, and runs heuristic structured extraction", async () => {
    getObjectBuffer.mockResolvedValue(
      Buffer.from(
        "LEGAL SERVICES AGREEMENT dated 2026-03-03 between Plaintiff: Jane Doe and Defendant: Acme."
      )
    );

    const result = await processDocument(documentId, caseId);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("COMPLETED");

    const updateData = prisma.document.update.mock.calls.at(-1)[0].data;
    expect(updateData.status).toBe("COMPLETED");
    expect(updateData.extractedText).toMatch(/LEGAL SERVICES AGREEMENT/);
    expect(updateData.structured.extractionMethod).toBe("heuristic");
    expect(updateData.structured.extractedFields.length).toBeGreaterThan(0);
    expect(updateData.failureCount).toBe(0);
  });

  it("prevents duplicate processing of an in-flight document", async () => {
    prisma.document.findFirst.mockResolvedValue({
      ...baseDocument,
      status: "PROCESSING",
    });

    const result = await processDocument(documentId, caseId);
    expect(result).toMatchObject({ ok: false, code: "ALREADY_PROCESSING" });
    expect(prisma.document.update).not.toHaveBeenCalled();
    expect(getObjectBuffer).not.toHaveBeenCalled();
  });

  it("reports a missing document", async () => {
    prisma.document.findFirst.mockResolvedValue(null);
    const result = await processDocument(documentId, caseId);
    expect(result).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("rejects a concurrent run that loses the atomic status claim", async () => {
    prisma.document.updateMany.mockResolvedValue({ count: 0 });

    const result = await processDocument(documentId, caseId);
    expect(result).toMatchObject({ ok: false, code: "ALREADY_PROCESSING" });
    expect(getObjectBuffer).not.toHaveBeenCalled();
  });

  it("persists a failure when storage cannot be read", async () => {
    getObjectBuffer.mockRejectedValue(new Error("network"));

    const result = await processDocument(documentId, caseId);
    expect(result).toMatchObject({ ok: false, code: "STORAGE_READ_FAILED" });

    const updateData = prisma.document.update.mock.calls.at(-1)[0].data;
    expect(updateData.status).toBe("FAILED");
    expect(updateData.error.code).toBe("STORAGE_READ_FAILED");
    expect(updateData.failureCount).toEqual({ increment: 1 });
  });

  it("auto-indexes after successful extraction when embeddings are configured", async () => {
    isEmbeddingConfigured.mockReturnValue(true);
    indexDocument.mockResolvedValue({ chunkCount: 2 });
    getObjectBuffer.mockResolvedValue(Buffer.from("Agreement text for indexing."));

    const result = await processDocument(documentId, caseId);

    expect(result.ok).toBe(true);
    expect(indexDocument).toHaveBeenCalledWith(documentId);
  });

  it("never fails extraction when auto-indexing fails", async () => {
    isEmbeddingConfigured.mockReturnValue(true);
    indexDocument.mockRejectedValue(new Error("provider exploded"));
    getObjectBuffer.mockResolvedValue(Buffer.from("Agreement text for indexing."));

    const result = await processDocument(documentId, caseId);

    expect(result.ok).toBe(true);
    expect(result.status).toBe("COMPLETED");
  });

  it("skips auto-indexing when embeddings are not configured", async () => {
    isEmbeddingConfigured.mockReturnValue(false);
    getObjectBuffer.mockResolvedValue(Buffer.from("Agreement text."));

    const result = await processDocument(documentId, caseId);

    expect(result.ok).toBe(true);
    expect(indexDocument).not.toHaveBeenCalled();
  });

  it("reclaims a stale PROCESSING document and processes it to completion", async () => {
    prisma.document.findFirst.mockResolvedValue({
      ...baseDocument,
      status: "PROCESSING",
      updatedAt: new Date(Date.now() - 10 * 60 * 1000),
    });
    getObjectBuffer.mockResolvedValue(Buffer.from("Recovered agreement text."));

    const result = await processDocument(documentId, caseId);

    expect(result.ok).toBe(true);
    expect(result.status).toBe("COMPLETED");
    expect(getObjectBuffer).toHaveBeenCalledTimes(1);
    // The reclaim used the stale-updatedAt conditional update.
    expect(prisma.document.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "PROCESSING", updatedAt: expect.any(Object) }),
      })
    );
  });

  it("refuses to reclaim a PROCESSING document with a fresh heartbeat", async () => {
    prisma.document.findFirst.mockResolvedValue({
      ...baseDocument,
      status: "PROCESSING",
      updatedAt: new Date(),
    });

    const result = await processDocument(documentId, caseId);

    expect(result).toMatchObject({ ok: false, code: "ALREADY_PROCESSING" });
    expect(prisma.document.updateMany).not.toHaveBeenCalled();
    expect(getObjectBuffer).not.toHaveBeenCalled();
  });

  it("loses safely when another retry reclaims the stale job first", async () => {
    prisma.document.findFirst.mockResolvedValue({
      ...baseDocument,
      status: "PROCESSING",
      updatedAt: new Date(Date.now() - 10 * 60 * 1000),
    });
    prisma.document.updateMany.mockResolvedValue({ count: 0 });

    const result = await processDocument(documentId, caseId);

    expect(result).toMatchObject({ ok: false, code: "ALREADY_PROCESSING" });
    expect(getObjectBuffer).not.toHaveBeenCalled();
  });

  it("persists FAILED when a reclaimed job then fails in storage", async () => {
    prisma.document.findFirst.mockResolvedValue({
      ...baseDocument,
      status: "PROCESSING",
      updatedAt: new Date(Date.now() - 10 * 60 * 1000),
    });
    getObjectBuffer.mockRejectedValue(new Error("storage down"));

    const result = await processDocument(documentId, caseId);

    expect(result).toMatchObject({ ok: false, code: "STORAGE_READ_FAILED" });
    const updateData = prisma.document.update.mock.calls.at(-1)[0].data;
    expect(updateData.status).toBe("FAILED");
    expect(updateData.error.code).toBe("STORAGE_READ_FAILED");
  });

  it("heartbeats updatedAt while processing and stops after completion", async () => {
    vi.useFakeTimers();
    try {
      let resolveBuffer;
      getObjectBuffer.mockImplementation(
        () => new Promise((resolve) => { resolveBuffer = resolve; })
      );

      const pending = processDocument(documentId, caseId);
      await vi.advanceTimersByTimeAsync(0);
      const callsAfterClaim = prisma.document.updateMany.mock.calls.length;

      await vi.advanceTimersByTimeAsync(20_000);
      expect(prisma.document.updateMany.mock.calls.length).toBeGreaterThan(callsAfterClaim);

      resolveBuffer(Buffer.from("Heartbeat agreement text."));
      const result = await pending;
      expect(result.ok).toBe(true);

      const callsAtCompletion = prisma.document.updateMany.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(prisma.document.updateMany.mock.calls.length).toBe(callsAtCompletion);
    } finally {
      vi.useRealTimers();
    }
  });

  it("persists the OCR-required message for empty text", async () => {
    getObjectBuffer.mockResolvedValue(Buffer.alloc(0));

    const result = await processDocument(documentId, caseId);
    expect(result).toMatchObject({ ok: false, code: "EMPTY_FILE" });

    const updateData = prisma.document.update.mock.calls.at(-1)[0].data;
    expect(updateData.status).toBe("FAILED");
    expect(updateData.error.code).toBe("EMPTY_FILE");
  });
});
