import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";
process.env.GEMINI_API_KEY = "test-only-fake-key";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    document: { findFirst: vi.fn() },
  },
}));

vi.mock("../indexing.js", () => {
  class IndexingError extends Error {
    constructor(code, message, httpStatus) {
      super(message);
      this.name = "IndexingError";
      this.code = code;
      this.httpStatus = httpStatus;
    }
  }
  return {
    IndexingError,
    indexDocument: vi.fn(),
    isEmbeddingConfigured: vi.fn(() => true),
  };
});

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";
import { IndexingError, indexDocument, isEmbeddingConfigured } from "../indexing.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const clientToken = jwt.sign({ sub: "client-1", role: "CLIENT" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const documentId = "22222222-2222-4222-8222-222222222222";
const url = `/api/cases/${caseId}/documents/${documentId}/index`;

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  isEmbeddingConfigured.mockReturnValue(true);
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: id === "client-1" ? "CLIENT" : "LAWYER" })
  );
  prisma.case.findFirst.mockResolvedValue({ id: caseId });
  prisma.document.findFirst.mockResolvedValue({ id: documentId, status: "COMPLETED" });
  indexDocument.mockResolvedValue({
    documentId,
    chunkCount: 3,
    indexedAt: new Date("2026-12-13T00:00:00.000Z"),
  });
});

describe("POST /api/cases/:caseId/documents/:documentId/index", () => {
  it("indexes a completed document and returns chunk count", async () => {
    const res = await request(app).post(url).set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      documentId,
      indexStatus: "INDEXED",
      chunkCount: 3,
    });
    expect(indexDocument).toHaveBeenCalledWith(documentId);
  });

  it("requires authentication and lawyer role", async () => {
    expectErrorShape(await request(app).post(url), 401, "UNAUTHENTICATED");
    expectErrorShape(
      await request(app).post(url).set("Authorization", `Bearer ${clientToken}`),
      403,
      "FORBIDDEN"
    );
  });

  it("rejects malformed ids", async () => {
    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/not-a-uuid/index`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
  });

  it("returns 404 for a case owned by another lawyer", async () => {
    prisma.case.findFirst.mockResolvedValue(null);

    const res = await request(app).post(url).set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 404, "NOT_FOUND");
    expect(indexDocument).not.toHaveBeenCalled();
  });

  it("returns 404 for a document in another case", async () => {
    prisma.document.findFirst.mockResolvedValue(null);

    const res = await request(app).post(url).set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 404, "NOT_FOUND");
    expect(indexDocument).not.toHaveBeenCalled();
  });

  it("returns 409 when the document has not been processed", async () => {
    prisma.document.findFirst.mockResolvedValue({ id: documentId, status: "PENDING" });

    const res = await request(app).post(url).set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 409, "DOCUMENT_NOT_PROCESSED");
    expect(indexDocument).not.toHaveBeenCalled();
  });

  it("returns 503 when embeddings are not configured", async () => {
    isEmbeddingConfigured.mockReturnValue(false);

    const res = await request(app).post(url).set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 503, "EMBEDDING_NOT_CONFIGURED");
    expect(indexDocument).not.toHaveBeenCalled();
  });

  it("maps a concurrent indexing conflict to 409", async () => {
    indexDocument.mockRejectedValue(
      new IndexingError("INDEXING_IN_PROGRESS", "This document is already being indexed.", 409)
    );

    const res = await request(app).post(url).set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 409, "INDEXING_IN_PROGRESS");
  });

  it("maps provider failures to a safe error response without leaking details", async () => {
    indexDocument.mockRejectedValue(
      new IndexingError(
        "EMBEDDING_PROVIDER_ERROR",
        "The embedding provider request failed.",
        502
      )
    );

    const res = await request(app).post(url).set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 502, "EMBEDDING_PROVIDER_ERROR");
    expect(res.body.error.message).not.toContain("SECRET");
  });
});
