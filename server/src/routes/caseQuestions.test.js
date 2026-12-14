import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    document: { count: vi.fn() },
    chatMessage: { create: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("../ai/rag.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    embedQuestion: vi.fn(),
    retrieveChunks: vi.fn(),
    generateGroundedAnswer: vi.fn(),
  };
});

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";
import {
  embedQuestion,
  generateGroundedAnswer,
  RagError,
  retrieveChunks,
} from "../ai/rag.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const clientToken = jwt.sign({ sub: "client-1", role: "CLIENT" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const chunkId = "33333333-3333-4333-8333-333333333333";
const documentId = "22222222-2222-4222-8222-222222222222";
const askUrl = `/api/cases/${caseId}/ask`;

const retrievedChunk = {
  chunkId,
  documentId,
  documentName: "contract.txt",
  chunkIndex: 0,
  page: null,
  content: "The filing deadline is thirty days after signing.",
  distance: 0.2,
};

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: id === "client-1" ? "CLIENT" : "LAWYER" })
  );
  prisma.case.findFirst.mockResolvedValue({ id: caseId });
  prisma.document.count.mockResolvedValue(1);
  prisma.$transaction.mockResolvedValue([]);
  embedQuestion.mockResolvedValue(Array.from({ length: 768 }, () => 0.01));
  retrieveChunks.mockResolvedValue([retrievedChunk]);
  generateGroundedAnswer.mockResolvedValue({
    answer: "Thirty days after signing.",
    citationIds: [chunkId],
  });
});

describe("POST /api/cases/:caseId/ask", () => {
  it("answers with cited sources and persists the exchange", async () => {
    const res = await request(app)
      .post(askUrl)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ question: "When is the filing deadline?" });

    expect(res.status).toBe(200);
    expect(res.body.answer).toContain("Thirty days");
    expect(res.body.notFound).toBe(false);
    expect(res.body.sources).toHaveLength(1);
    expect(res.body.sources[0]).toMatchObject({ chunkId, documentId, documentName: "contract.txt" });
    expect(generateGroundedAnswer).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it("requires authentication and lawyer role", async () => {
    expectErrorShape(
      await request(app).post(askUrl).send({ question: "anything?" }),
      401,
      "UNAUTHENTICATED"
    );
    expectErrorShape(
      await request(app).post(askUrl).set("Authorization", `Bearer ${clientToken}`).send({ question: "anything?" }),
      403,
      "FORBIDDEN"
    );
  });

  it("validates the question body", async () => {
    const res = await request(app)
      .post(askUrl)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ question: "no" });
    expectErrorShape(res, 400, "VALIDATION_ERROR");
    expect(embedQuestion).not.toHaveBeenCalled();
  });

  it("404s for another lawyer's case without embedding or generating", async () => {
    prisma.case.findFirst.mockResolvedValue(null);

    const res = await request(app)
      .post(askUrl)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ question: "When is the deadline?" });

    expectErrorShape(res, 404, "NOT_FOUND");
    expect(embedQuestion).not.toHaveBeenCalled();
    expect(generateGroundedAnswer).not.toHaveBeenCalled();
  });

  it("returns 409 when no documents are indexed in the case", async () => {
    prisma.document.count.mockResolvedValue(0);

    const res = await request(app)
      .post(askUrl)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ question: "When is the deadline?" });

    expectErrorShape(res, 409, "NO_INDEXED_DOCUMENTS");
    expect(embedQuestion).not.toHaveBeenCalled();
  });

  it("returns the fixed not-found answer without calling generation when nothing passes the threshold", async () => {
    retrieveChunks.mockResolvedValue([{ ...retrievedChunk, distance: 0.9 }]);

    const res = await request(app)
      .post(askUrl)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ question: "What is the quantum banana price?" });

    expect(res.status).toBe(200);
    expect(res.body.notFound).toBe(true);
    expect(res.body.answer).toMatch(/could not find relevant information/i);
    expect(generateGroundedAnswer).not.toHaveBeenCalled();
    // The not-found exchange is still persisted for history.
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it("maps invalid-citation provider output to a safe 502 and does not persist", async () => {
    generateGroundedAnswer.mockRejectedValue(
      new RagError("RAG_INVALID_CITATION", "The AI provider cited a source that was not retrieved.", 502)
    );

    const res = await request(app)
      .post(askUrl)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ question: "When is the deadline?" });

    expectErrorShape(res, 502, "RAG_INVALID_CITATION");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("GET /api/cases/:caseId/ask/history", () => {
  it("returns history and indexed flag for the owner", async () => {
    prisma.chatMessage.findMany.mockResolvedValue([
      { id: "m1", role: "USER", content: "When?", sources: null, createdAt: new Date() },
    ]);

    const res = await request(app)
      .get(`${askUrl}/history`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.messages).toHaveLength(1);
    expect(res.body.hasIndexedDocuments).toBe(true);
  });

  it("404s for another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);

    const res = await request(app)
      .get(`${askUrl}/history`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 404, "NOT_FOUND");
  });
});
