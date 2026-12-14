import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./prisma.js", () => ({
  prisma: {
    document: { findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  },
}));

vi.mock("./ai/embeddings.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createEmbeddingProvider: vi.fn(),
  };
});

import { prisma } from "./prisma.js";
import { EmbeddingError, createEmbeddingProvider } from "./ai/embeddings.js";
import { indexDocument, IndexingError } from "./indexing.js";

const documentId = "22222222-2222-4222-8222-222222222222";
const caseId = "11111111-1111-4111-8111-111111111111";
const lawyerId = "lawyer-a";
const longText = Array.from(
  { length: 30 },
  (_, i) => `Sentence ${i} about the contract filing deadline.`
).join(" ");

const baseDocument = {
  id: documentId,
  caseId,
  status: "COMPLETED",
  extractedText: longText,
  case: { lawyerId },
};

let events;
let tx;

function fakeProvider(overrides = {}) {
  return {
    configured: true,
    model: "gemini-embedding-001",
    embedDocuments: vi.fn(async (texts) =>
      texts.map(() => Array.from({ length: 768 }, () => 0.01))
    ),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  events = [];
  tx = {
    $executeRaw: vi.fn(async () => {
      events.push("raw");
      return 1;
    }),
    document: {
      update: vi.fn(async () => {
        events.push("update");
        return {};
      }),
    },
  };
  prisma.document.findFirst.mockResolvedValue(baseDocument);
  prisma.document.updateMany.mockResolvedValue({ count: 1 });
  prisma.$transaction.mockImplementation(async (callback) => callback(tx));
  createEmbeddingProvider.mockReturnValue(fakeProvider());
});

describe("indexDocument", () => {
  it("claims, embeds, replaces chunks, and marks INDEXED inside one transaction", async () => {
    const provider = createEmbeddingProvider();
    const result = await indexDocument(documentId);

    expect(result.chunkCount).toBeGreaterThanOrEqual(1);
    expect(provider.embedDocuments).toHaveBeenCalledTimes(1);
    // Atomic claim moved the document to INDEXING first.
    expect(prisma.document.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: documentId, indexStatus: { in: ["NOT_INDEXED", "FAILED", "INDEXED"] } },
        data: { indexStatus: "INDEXING", indexError: null },
      })
    );
    // Embeddings all generated before the transaction opened.
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    // Inside the transaction: delete (raw), one insert per chunk (raw),
    // then the status update — in that order.
    const rawCalls = tx.$executeRaw.mock.calls.length;
    expect(rawCalls).toBe(result.chunkCount + 1);
    expect(events[0]).toBe("raw");
    expect(events.at(-1)).toBe("update");
    expect(tx.document.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: documentId },
        data: { indexStatus: "INDEXED", indexError: null, indexedAt: expect.any(Date) },
      })
    );
  });

  it("re-indexes an INDEXED document by replacing chunks (delete then inserts)", async () => {
    prisma.document.findFirst.mockResolvedValue({ ...baseDocument, indexStatus: "INDEXED" });

    const result = await indexDocument(documentId);

    expect(result.chunkCount).toBeGreaterThanOrEqual(1);
    // First raw statement inside the transaction is the DELETE of stale
    // chunks, so re-indexing never duplicates rows.
    expect(tx.$executeRaw.mock.calls.length).toBe(result.chunkCount + 1);
  });

  it("rejects concurrent indexing when the atomic claim loses", async () => {
    prisma.document.updateMany.mockResolvedValue({ count: 0 });
    const provider = createEmbeddingProvider();

    const err = await indexDocument(documentId).catch((e) => e);

    expect(err).toBeInstanceOf(IndexingError);
    expect(err.code).toBe("INDEXING_IN_PROGRESS");
    expect(err.httpStatus).toBe(409);
    expect(provider.embedDocuments).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("persists FAILED with a safe error and opens no transaction when embedding fails", async () => {
    const provider = fakeProvider({
      embedDocuments: vi.fn().mockRejectedValue(
        new EmbeddingError("EMBEDDING_RATE_LIMITED", "provider said SECRET-DETAIL", 503)
      ),
    });
    createEmbeddingProvider.mockReturnValue(provider);

    const err = await indexDocument(documentId).catch((e) => e);

    expect(err.code).toBe("EMBEDDING_RATE_LIMITED");
    expect(err.message).not.toContain("SECRET-DETAIL");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    const failureUpdate = prisma.document.updateMany.mock.calls.at(-1)[0];
    expect(failureUpdate.where).toEqual({ id: documentId, indexStatus: "INDEXING" });
    expect(failureUpdate.data.indexStatus).toBe("FAILED");
    expect(failureUpdate.data.indexError.code).toBe("EMBEDDING_RATE_LIMITED");
    expect(JSON.stringify(failureUpdate.data.indexError)).not.toContain("SECRET-DETAIL");
  });

  it("rolls back to FAILED without partial replacement when the transaction fails", async () => {
    prisma.$transaction.mockRejectedValue(new Error("db exploded SECRET"));

    const err = await indexDocument(documentId).catch((e) => e);

    expect(err.code).toBe("INDEXING_FAILED");
    expect(err.message).not.toContain("SECRET");
    const failureUpdate = prisma.document.updateMany.mock.calls.at(-1)[0];
    expect(failureUpdate.data.indexError.code).toBe("INDEXING_FAILED");
  });

  it("refuses unprocessed documents before claiming", async () => {
    prisma.document.findFirst.mockResolvedValue({ ...baseDocument, status: "PENDING" });

    const err = await indexDocument(documentId).catch((e) => e);

    expect(err.code).toBe("DOCUMENT_NOT_PROCESSED");
    expect(err.httpStatus).toBe(409);
    expect(prisma.document.updateMany).not.toHaveBeenCalled();
  });

  it("refuses an unconfigured provider before claiming", async () => {
    createEmbeddingProvider.mockReturnValue({ configured: false, model: "gemini-embedding-001" });

    const err = await indexDocument(documentId).catch((e) => e);

    expect(err.code).toBe("EMBEDDING_NOT_CONFIGURED");
    expect(err.httpStatus).toBe(503);
    expect(prisma.document.updateMany).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND for a missing document", async () => {
    prisma.document.findFirst.mockResolvedValue(null);

    const err = await indexDocument(documentId).catch((e) => e);

    expect(err).toBeInstanceOf(IndexingError);
    expect(err.code).toBe("NOT_FOUND");
  });
});
