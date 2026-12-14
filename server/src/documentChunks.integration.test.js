import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  disconnectRealDb,
  getLawyerFixtures,
  prisma,
  RUN_ID,
} from "./test-support/realDb.js";

// NOT RUN without explicit approval. Requires migration
// 20261217120000_add_document_chunks applied to the development database
// (creates the `vector` extension and DocumentChunk table) and writes only
// RUN_ID-namespaced records, cleaned up in afterAll. Embeddings here are
// fixed fake unit vectors — no Gemini calls are made.

let lawyerA;
let lawyerB;
let clientId;
let caseId;
let documentId;
let cascadeDocumentId;
const createdDocumentIds = [];

// Deterministic finite 768-dimension unit-basis vector.
const FAKE_VECTOR = Array.from({ length: 768 }, (_, index) => (index === 0 ? 1 : 0));
const vectorLiteral = `[${FAKE_VECTOR.map(String).join(",")}]`;

async function insertChunk({ docId, chunkIndex, lawyerId, caseId: chunkCaseId, page = null }) {
  await prisma.$executeRaw`
    INSERT INTO "DocumentChunk"
      ("id", "documentId", "caseId", "lawyerId", "chunkIndex", "content", "page", "embedding", "embeddingModel")
    VALUES (
      ${randomUUID()}, ${docId}, ${chunkCaseId}, ${lawyerId}, ${chunkIndex},
      ${`integration chunk ${chunkIndex}`}, ${page}, ${vectorLiteral}::vector,
      ${"gemini-embedding-001"}
    )
  `;
}

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;

  const client = await prisma.client.create({
    data: { name: `Chunk Schema Integration Client ${RUN_ID}`, lawyerId: lawyerA.id },
  });
  clientId = client.id;

  const caseRecord = await prisma.case.create({
    data: {
      title: `Chunk Schema Integration Case ${RUN_ID}`,
      caseNumber: `CHUNK-TEST-${RUN_ID}`,
      lawyerId: lawyerA.id,
      clientId,
    },
  });
  caseId = caseRecord.id;

  const document = await prisma.document.create({
    data: {
      originalName: "integration-chunk-source.txt",
      objectKey: `cases/${caseId}/${randomUUID()}`,
      mimeType: "text/plain",
      size: 128,
      caseId,
    },
  });
  documentId = document.id;
  createdDocumentIds.push(documentId);
});

afterAll(async () => {
  try {
    // DocumentChunk rows cascade with their Document; delete leaf-first
    // because Case/Client relations are Restrict.
    await prisma.document.deleteMany({ where: { id: { in: createdDocumentIds } } });
    await prisma.case.deleteMany({ where: { id: caseId } });
    await prisma.client.deleteMany({ where: { id: clientId } });
  } finally {
    await disconnectRealDb();
  }
});

describe("Document indexing schema (real dev database)", () => {
  it("defaults new documents to NOT_INDEXED with empty indexedAt/indexError", async () => {
    const document = await prisma.document.findUnique({
      where: { id: documentId },
      select: { indexStatus: true, indexedAt: true, indexError: true },
    });

    expect(document.indexStatus).toBe("NOT_INDEXED");
    expect(document.indexedAt).toBeNull();
    expect(document.indexError).toBeNull();
  });

  it("has the pgvector extension available", async () => {
    const rows = await prisma.$queryRaw`
      SELECT extname FROM pg_extension WHERE extname = 'vector'
    `;
    expect(rows).toHaveLength(1);
  });

  it("stores and reads back 768-dimension embeddings via parameterized raw SQL", async () => {
    await insertChunk({ docId: documentId, chunkIndex: 0, lawyerId: lawyerA.id, caseId, page: 2 });
    await insertChunk({ docId: documentId, chunkIndex: 1, lawyerId: lawyerA.id, caseId });

    const rows = await prisma.$queryRaw`
      SELECT "chunkIndex", "page", "embeddingModel", vector_dims("embedding") AS dims
      FROM "DocumentChunk"
      WHERE "documentId" = ${documentId}
      ORDER BY "chunkIndex" ASC
    `;

    expect(rows).toHaveLength(2);
    expect(Number(rows[0].dims)).toBe(768);
    expect(rows[0].page).toBe(2);
    expect(rows[1].page).toBeNull();
    expect(rows[0].embeddingModel).toBe("gemini-embedding-001");
  });

  it("rejects a duplicate (documentId, chunkIndex)", async () => {
    await expect(
      insertChunk({ docId: documentId, chunkIndex: 0, lawyerId: lawyerA.id, caseId })
    ).rejects.toThrow();
  });

  it("scopes chunks by lawyerId and caseId at the data layer", async () => {
    const forA = await prisma.$queryRaw`
      SELECT "chunkIndex" FROM "DocumentChunk"
      WHERE "lawyerId" = ${lawyerA.id} AND "caseId" = ${caseId}
      ORDER BY "chunkIndex" ASC
    `;
    const forB = await prisma.$queryRaw`
      SELECT "chunkIndex" FROM "DocumentChunk"
      WHERE "lawyerId" = ${lawyerB.id} AND "caseId" = ${caseId}
    `;

    expect(forA.map((row) => row.chunkIndex)).toEqual([0, 1]);
    expect(forB).toHaveLength(0);
  });

  it("rejects an invalid DocumentIndexStatus value at the database", async () => {
    await expect(
      prisma.$executeRaw`
        UPDATE "Document" SET "indexStatus" = ${"BOGUS"}::"DocumentIndexStatus"
        WHERE "id" = ${documentId}
      `
    ).rejects.toThrow();

    const document = await prisma.document.findUnique({
      where: { id: documentId },
      select: { indexStatus: true },
    });
    expect(document.indexStatus).toBe("NOT_INDEXED");
  });

  it("cascades chunk deletion when the parent document is deleted", async () => {
    const extra = await prisma.document.create({
      data: {
        originalName: "integration-cascade-source.txt",
        objectKey: `cases/${caseId}/${randomUUID()}`,
        mimeType: "text/plain",
        size: 64,
        caseId,
      },
    });
    cascadeDocumentId = extra.id;
    createdDocumentIds.push(cascadeDocumentId);

    await insertChunk({ docId: cascadeDocumentId, chunkIndex: 0, lawyerId: lawyerA.id, caseId });
    expect(await prisma.documentChunk.count({ where: { documentId: cascadeDocumentId } })).toBe(1);

    await prisma.document.delete({ where: { id: cascadeDocumentId } });
    expect(await prisma.documentChunk.count({ where: { documentId: cascadeDocumentId } })).toBe(0);
  });
});
