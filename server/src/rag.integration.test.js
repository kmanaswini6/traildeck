import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./ai/embeddings.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createEmbeddingProvider: vi.fn(),
    isEmbeddingConfigured: vi.fn(() => true),
  };
});

vi.mock("./ai/provider.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createProvider: vi.fn(),
  };
});

import request from "supertest";
import { app } from "./app.js";
import { createEmbeddingProvider } from "./ai/embeddings.js";
import { createProvider } from "./ai/provider.js";
import { indexDocument } from "./indexing.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Real dev-DB RAG integration. Embeddings and chat generation are faked
// deterministically; chunking, persistence, retrieval SQL, HTTP, ownership
// and cleanup are real. Documents are indexed through the real pipeline.

const unit = (index) => Array.from({ length: 768 }, (_, i) => (i === index ? 1 : 0));
const TEXT_A = Array.from(
  { length: 30 },
  (_, i) => `Sentence ${i}: the contract filing deadline is thirty days after the contract was signed.`
).join(" ");
const TEXT_B = Array.from(
  { length: 30 },
  (_, i) => `Sentence ${i}: the lease rent is due on the first day of each month.`
).join(" ");

let lawyerA;
let lawyerB;
let caseAId;
let caseBId;
let documentAId;
let documentBId;
const createdDocumentIds = [];
const createdCaseIds = [];
const createdClientIds = [];
let generateBehavior = "cite-first";

function useFakeEmbeddings() {
  createEmbeddingProvider.mockReturnValue({
    configured: true,
    model: "gemini-embedding-001",
    embedDocuments: vi.fn(async (texts) => texts.map(() => unit(0))),
    embedQuery: vi.fn(async (text) => (text.toLowerCase().includes("banana") ? unit(1) : unit(0))),
  });
}

function useFakeChat() {
  createProvider.mockReturnValue({
    generateContent: vi.fn(async (messages) => {
      const prompt = messages[0].content;
      if (generateBehavior === "bogus-citation") {
        return {
          success: true,
          data: { answer: "Invented answer.", citations: ["99999999-9999-4999-8999-999999999999"] },
        };
      }
      const match = prompt.match(/\[([0-9a-f]{8}-[0-9a-f-]{27,})\]/i);
      return {
        success: true,
        data: {
          answer: "Based on the indexed documents, the contract filing deadline is thirty days after signing.",
          citations: match ? [match[1]] : [],
        },
      };
    }),
  });
}

async function createCaseWithDocument({ lawyer, title, caseNumber, text, name }) {
  const client = await prisma.client.create({
    data: { name: `${title} Client ${RUN_ID}`, lawyerId: lawyer.id },
  });
  createdClientIds.push(client.id);
  const caseRecord = await prisma.case.create({
    data: { title, caseNumber, lawyerId: lawyer.id, clientId: client.id },
  });
  createdCaseIds.push(caseRecord.id);
  const document = await prisma.document.create({
    data: {
      originalName: name,
      objectKey: `cases/${caseRecord.id}/${randomUUID()}`,
      mimeType: "text/plain",
      size: text.length,
      caseId: caseRecord.id,
      status: "COMPLETED",
      extractedText: text,
    },
  });
  createdDocumentIds.push(document.id);
  return { caseId: caseRecord.id, documentId: document.id };
}

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;
  useFakeEmbeddings();
  useFakeChat();

  const a = await createCaseWithDocument({
    lawyer: lawyerA,
    title: `RAG Integration Case A ${RUN_ID}`,
    caseNumber: `RAG-A-${RUN_ID}`,
    text: TEXT_A,
    name: "contract-a.txt",
  });
  caseAId = a.caseId;
  documentAId = a.documentId;

  const b = await createCaseWithDocument({
    lawyer: lawyerB,
    title: `RAG Integration Case B ${RUN_ID}`,
    caseNumber: `RAG-B-${RUN_ID}`,
    text: TEXT_B,
    name: "lease-b.txt",
  });
  caseBId = b.caseId;
  documentBId = b.documentId;

  await indexDocument(documentAId);
  await indexDocument(documentBId);
});

beforeEach(() => {
  generateBehavior = "cite-first";
  useFakeEmbeddings();
  useFakeChat();
});

afterAll(async () => {
  try {
    await prisma.document.deleteMany({ where: { id: { in: createdDocumentIds } } });
    await prisma.case.deleteMany({ where: { id: { in: createdCaseIds } } });
    await prisma.client.deleteMany({ where: { id: { in: createdClientIds } } });
  } finally {
    await disconnectRealDb();
  }
});

describe("case RAG ask (real dev DB, fake provider)", () => {
  it("answers with citations from the case's own documents and persists history", async () => {
    const res = await request(app)
      .post(`/api/cases/${caseAId}/ask`)
      .set("Authorization", `Bearer ${signAs(lawyerA)}`)
      .send({ question: "When is the contract filing deadline?" });

    expect(res.status).toBe(200);
    expect(res.body.notFound).toBe(false);
    expect(res.body.sources.length).toBeGreaterThan(0);
    expect(res.body.sources[0].documentId).toBe(documentAId);
    expect(res.body.sources[0].documentName).toBe("contract-a.txt");

    const history = await request(app)
      .get(`/api/cases/${caseAId}/ask/history`)
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);
    expect(history.status).toBe(200);
    expect(history.body.hasIndexedDocuments).toBe(true);
    expect(history.body.messages.map((m) => m.role)).toEqual(["USER", "ASSISTANT"]);
  });

  it("returns the fixed not-found answer without generation for off-topic questions", async () => {
    const chat = createProvider();
    const res = await request(app)
      .post(`/api/cases/${caseAId}/ask`)
      .set("Authorization", `Bearer ${signAs(lawyerA)}`)
      .send({ question: "What is the current banana market price?" });

    expect(res.status).toBe(200);
    expect(res.body.notFound).toBe(true);
    expect(chat.generateContent).not.toHaveBeenCalled();
  });

  it("rejects citations outside the retrieved set and does not persist", async () => {
    generateBehavior = "bogus-citation";
    const before = await prisma.chatMessage.count({ where: { caseId: caseAId } });

    const res = await request(app)
      .post(`/api/cases/${caseAId}/ask`)
      .set("Authorization", `Bearer ${signAs(lawyerA)}`)
      .send({ question: "When is the contract filing deadline?" });

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("RAG_INVALID_CITATION");
    expect(await prisma.chatMessage.count({ where: { caseId: caseAId } })).toBe(before);
  });

  it("isolates cases across lawyers", async () => {
    const cross = await request(app)
      .post(`/api/cases/${caseAId}/ask`)
      .set("Authorization", `Bearer ${signAs(lawyerB)}`)
      .send({ question: "When is the contract filing deadline?" });
    expect(cross.status).toBe(404);

    const historyCross = await request(app)
      .get(`/api/cases/${caseAId}/ask/history`)
      .set("Authorization", `Bearer ${signAs(lawyerB)}`);
    expect(historyCross.status).toBe(404);
  });
});

describe("semantic search (real dev DB, fake provider)", () => {
  it("returns only the requesting lawyer's indexed chunks across their cases", async () => {
    const resA = await request(app)
      .get("/api/documents/semantic-search?q=contract+filing+deadline")
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);
    expect(resA.status).toBe(200);
    expect(resA.body.data.length).toBeGreaterThan(0);
    expect(resA.body.data.every((r) => r.caseId === caseAId)).toBe(true);
    expect(resA.body.data[0].similarity).toBeGreaterThan(0.9);

    const resB = await request(app)
      .get("/api/documents/semantic-search?q=contract+filing+deadline")
      .set("Authorization", `Bearer ${signAs(lawyerB)}`);
    expect(resB.status).toBe(200);
    expect(resB.body.data.every((r) => r.caseId === caseBId)).toBe(true);
  });

  it("excludes chunks belonging to documents that are not INDEXED", async () => {
    // Regression: a chunk whose document is NOT_INDEXED must never surface
    // in semantic search, even with a perfect embedding match.
    const extra = await prisma.document.create({
      data: {
        originalName: "not-indexed-source.txt",
        objectKey: `cases/${caseAId}/${randomUUID()}`,
        mimeType: "text/plain",
        size: 64,
        caseId: caseAId,
        status: "COMPLETED",
        extractedText: "Perfectly matching but deliberately not indexed content.",
      },
    });
    createdDocumentIds.push(extra.id);
    const literal = `[${unit(0).map(String).join(",")}]`;
    await prisma.$executeRaw`
      INSERT INTO "DocumentChunk"
        ("id", "documentId", "caseId", "lawyerId", "chunkIndex", "content", "page", "embedding", "embeddingModel")
      VALUES (${randomUUID()}, ${extra.id}, ${caseAId}, ${lawyerA.id}, 0, ${"Perfectly matching but deliberately not indexed content."}, ${null}, ${literal}::vector, ${"gemini-embedding-001"})
    `;

    const res = await request(app)
      .get("/api/documents/semantic-search?q=contract+filing+deadline")
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);

    expect(res.status).toBe(200);
    expect(res.body.data.some((r) => r.documentId === extra.id)).toBe(false);
  });

  it("returns no results for an orthogonal query", async () => {
    const res = await request(app)
      .get("/api/documents/semantic-search?q=banana+market+price")
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
    expect(res.body.data).toEqual([]);
  });
});
