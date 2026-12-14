import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

vi.mock("../ai/rag.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    embedQuestion: vi.fn(),
  };
});

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";
import { EmbeddingError } from "../ai/embeddings.js";
import { embedQuestion } from "../ai/rag.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockResolvedValue({ id: "lawyer-a", role: "LAWYER" });
  embedQuestion.mockResolvedValue(Array.from({ length: 768 }, () => 0.01));
  prisma.$queryRaw
    .mockResolvedValueOnce([{ count: 1n }])
    .mockResolvedValueOnce([
      {
        chunkId: "chunk-1",
        documentId: "doc-1",
        caseId: "case-1",
        chunkIndex: 0,
        content: "The filing deadline is thirty days after signing.",
        page: null,
        documentName: "contract.txt",
        caseTitle: "Contract Dispute",
        caseNumber: "C-001",
        distance: 0.2,
      },
    ]);
});

describe("GET /api/documents/semantic-search", () => {
  it("returns paginated semantic results with similarity", async () => {
    const res = await request(app)
      .get("/api/documents/semantic-search?q=When+is+the+filing+deadline&page=1&limit=10")
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.data[0]).toMatchObject({
      documentName: "contract.txt",
      caseTitle: "Contract Dispute",
      similarity: 0.8,
    });
    expect(embedQuestion).toHaveBeenCalledWith("When is the filing deadline");
  });

  it("requires authentication", async () => {
    expectErrorShape(await request(app).get("/api/documents/semantic-search?q=test"), 401, "UNAUTHENTICATED");
  });

  it("validates query params", async () => {
    expectErrorShape(
      await request(app).get("/api/documents/semantic-search?q=no").set("Authorization", `Bearer ${lawyerToken}`),
      400,
      "VALIDATION_ERROR"
    );
    expectErrorShape(
      await request(app)
        .get("/api/documents/semantic-search?q=valid+query&page=0")
        .set("Authorization", `Bearer ${lawyerToken}`),
      400,
      "VALIDATION_ERROR"
    );
  });

  it("maps unconfigured embeddings to a graceful 503", async () => {
    embedQuestion.mockRejectedValue(
      new EmbeddingError("EMBEDDING_NOT_CONFIGURED", "Embeddings are not configured on the server.", 503)
    );

    const res = await request(app)
      .get("/api/documents/semantic-search?q=when+is+the+deadline")
      .set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 503, "EMBEDDING_NOT_CONFIGURED");
  });
});
