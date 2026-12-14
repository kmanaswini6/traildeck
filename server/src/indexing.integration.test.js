import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("./ai/embeddings.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createEmbeddingProvider: vi.fn(),
    isEmbeddingConfigured: vi.fn(() => true),
  };
});

import request from "supertest";
import { app } from "./app.js";
import { EmbeddingError, createEmbeddingProvider } from "./ai/embeddings.js";
import { indexDocument } from "./indexing.js";
import {
  disconnectRealDb,
  getLawyerFixtures,
  prisma,
  RUN_ID,
  signAs,
} from "./test-support/realDb.js";

// Real dev-database integration for the indexing pipeline and HTTP endpoint.
// Embeddings are faked deterministically (unit vectors) — no Gemini calls.
// Requires migration 20261217120000 applied. Writes only RUN_ID records.

const unitVector = Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0));
const longText = Array.from(
  { length: 30 },
  (_, i) => `Sentence ${i} about the contract filing deadline in court.`
).join(" ");

let lawyerA;
let lawyerB;
let clientAId;
let clientBId;
let caseAId;
let caseBId;
let documentAId;
let documentBId;
const createdDocumentIds = [];
const createdCaseIds = [];
const createdClientIds = [];

function useFakeProvider(overrides = {}) {
  const provider = {
    configured: true,
    model: "gemini-embedding-001",
    embedDocuments: vi.fn(async (texts) => texts.map(() => [...unitVector])),
    ...overrides,
  };
  createEmbeddingProvider.mockReturnValue(provider);
  return provider;
}

async function createCompletedDocument({ caseId, name }) {
  const document = await prisma.document.create({
    data: {
      originalName: name,
      objectKey: `cases/${caseId}/${randomUUID()}`,
      mimeType: "text/plain",
      size: longText.length,
      caseId,
      status: "COMPLETED",
      extractedText: longText,
    },
  });
  createdDocumentIds.push(document.id);
  return document;
}

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;
  useFakeProvider();

  const clientA = await prisma.client.create({
    data: { name: `Indexing Integration Client A ${RUN_ID}`, lawyerId: lawyerA.id },
  });
  clientAId = clientA.id;
  createdClientIds.push(clientAId);

  const caseA = await prisma.case.create({
    data: {
      title: `Indexing Integration Case A ${RUN_ID}`,
      caseNumber: `IDX-A-${RUN_ID}`,
      lawyerId: lawyerA.id,
      clientId: clientAId,
    },
  });
  caseAId = caseA.id;
  createdCaseIds.push(caseAId);

  const clientB = await prisma.client.create({
    data: { name: `Indexing Integration Client B ${RUN_ID}`, lawyerId: lawyerB.id },
  });
  clientBId = clientB.id;
  createdClientIds.push(clientBId);

  const caseB = await prisma.case.create({
    data: {
      title: `Indexing Integration Case B ${RUN_ID}`,
      caseNumber: `IDX-B-${RUN_ID}`,
      lawyerId: lawyerB.id,
      clientId: clientBId,
    },
  });
  caseBId = caseB.id;
  createdCaseIds.push(caseBId);

  const docA = await createCompletedDocument({
    caseId: caseAId,
    name: "lawyer-a-source.txt",
  });
  documentAId = docA.id;

  const docB = await createCompletedDocument({
    caseId: caseBId,
    name: "lawyer-b-source.txt",
  });
  documentBId = docB.id;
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

describe("indexDocument against the real dev database (fake embeddings)", () => {
  it("indexes a completed document: chunks persisted, INDEXED, dims 768", async () => {
    const result = await indexDocument(documentAId);

    expect(result.chunkCount).toBeGreaterThanOrEqual(1);
    const document = await prisma.document.findUnique({ where: { id: documentAId } });
    expect(document.indexStatus).toBe("INDEXED");
    expect(document.indexedAt).toBeInstanceOf(Date);
    expect(document.indexError).toBeNull();

    const rows = await prisma.$queryRaw`
      SELECT "chunkIndex", "lawyerId", "caseId", "embeddingModel", vector_dims("embedding") AS dims
      FROM "DocumentChunk" WHERE "documentId" = ${documentAId}
      ORDER BY "chunkIndex" ASC
    `;
    expect(rows).toHaveLength(result.chunkCount);
    expect(rows.map((r) => r.chunkIndex)).toEqual(rows.map((_, i) => i));
    for (const row of rows) {
      expect(Number(row.dims)).toBe(768);
      expect(row.lawyerId).toBe(lawyerA.id);
      expect(row.caseId).toBe(caseAId);
      expect(row.embeddingModel).toBe("gemini-embedding-001");
    }
  });

  it("re-indexing replaces chunks without duplicates", async () => {
    const before = await prisma.$queryRaw`
      SELECT id FROM "DocumentChunk" WHERE "documentId" = ${documentAId}
    `;
    const beforeIds = new Set(before.map((r) => r.id));

    const result = await indexDocument(documentAId);

    const after = await prisma.$queryRaw`
      SELECT id FROM "DocumentChunk" WHERE "documentId" = ${documentAId}
    `;
    expect(after).toHaveLength(result.chunkCount);
    for (const row of after) {
      expect(beforeIds.has(row.id)).toBe(false);
    }
  });

  it("concurrent calls: exactly one wins the claim", async () => {
    useFakeProvider({
      embedDocuments: vi.fn(async (texts) => {
        // Wide overlap window: Neon round-trips can exceed a few hundred
        // ms, so the losing claim must land while the winner still embeds.
        await new Promise((resolve) => setTimeout(resolve, 2000));
        return texts.map(() => [...unitVector]);
      }),
    });

    const settled = await Promise.allSettled([
      indexDocument(documentAId),
      indexDocument(documentAId),
    ]);

    const fulfilled = settled.filter((s) => s.status === "fulfilled");
    const rejected = settled.filter((s) => s.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason.code).toBe("INDEXING_IN_PROGRESS");
  });

  it("provider failure marks FAILED with a safe error and keeps prior chunks", async () => {
    useFakeProvider({
      embedDocuments: vi.fn().mockRejectedValue(
        new EmbeddingError("EMBEDDING_PROVIDER_ERROR", "The embedding provider request failed.", 502)
      ),
    });
    const beforeCount = await prisma.documentChunk.count({ where: { documentId: documentAId } });
    expect(beforeCount).toBeGreaterThan(0);

    await expect(indexDocument(documentAId)).rejects.toMatchObject({
      code: "EMBEDDING_PROVIDER_ERROR",
    });

    const document = await prisma.document.findUnique({ where: { id: documentAId } });
    expect(document.indexStatus).toBe("FAILED");
    expect(document.indexError.code).toBe("EMBEDDING_PROVIDER_ERROR");
    expect(await prisma.documentChunk.count({ where: { documentId: documentAId } })).toBe(beforeCount);
  });

  it("cascades chunks when the document is deleted", async () => {
    useFakeProvider();
    const extra = await createCompletedDocument({
      caseId: caseAId,
      lawyerId: lawyerA.id,
      name: "cascade-source.txt",
    });
    await indexDocument(extra.id);
    expect(await prisma.documentChunk.count({ where: { documentId: extra.id } })).toBeGreaterThan(0);

    await prisma.document.delete({ where: { id: extra.id } });
    expect(await prisma.documentChunk.count({ where: { documentId: extra.id } })).toBe(0);
  });
});

describe("POST /index endpoint against the real dev database", () => {
  it("indexes for the owning lawyer and 404s for other lawyers and cross-case access", async () => {
    useFakeProvider();
    const tokenA = signAs(lawyerA);
    const tokenB = signAs(lawyerB);

    const ok = await request(app)
      .post(`/api/cases/${caseAId}/documents/${documentAId}/index`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(ok.status).toBe(200);
    expect(ok.body.indexStatus).toBe("INDEXED");

    const crossLawyer = await request(app)
      .post(`/api/cases/${caseAId}/documents/${documentAId}/index`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(crossLawyer.status).toBe(404);

    const crossCase = await request(app)
      .post(`/api/cases/${caseBId}/documents/${documentAId}/index`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(crossCase.status).toBe(404);

    const ownB = await request(app)
      .post(`/api/cases/${caseBId}/documents/${documentBId}/index`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(ownB.status).toBe(200);
  });
});
