import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("./ai/embeddings.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createEmbeddingProvider: vi.fn(() => ({
      configured: true,
      model: "gemini-embedding-001",
      embedDocuments: vi.fn(async (texts) =>
        texts.map(() => Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0)))
      ),
      embedQuery: vi.fn(async () => Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0))),
    })),
    isEmbeddingConfigured: vi.fn(() => true),
  };
});

import request from "supertest";
import { app } from "./app.js";
import { deleteStorageObject } from "./storage.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Real dev-DB recovery test for interrupted PROCESSING jobs. Uploads a real
// TXT through the normal API flow, simulates a crashed processing claim by
// backdating updatedAt, then verifies: fresh-heartbeat protection (409),
// cross-lawyer isolation (404), and stale reclaim through to COMPLETED +
// INDEXED. Embeddings are faked; extraction/storage/DB are real.

const TEXT = Buffer.from(
  "The recovery agreement requires delivery within forty-five days of signing.\n\nPayment is due ninety days after delivery."
);

let lawyerA;
let lawyerB;
let caseId;
let clientId;
let documentId;
let objectKey;

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;

  const client = await prisma.client.create({
    data: { name: `Recovery Client ${RUN_ID}`, lawyerId: lawyerA.id },
  });
  clientId = client.id;
  const caseRecord = await prisma.case.create({
    data: {
      title: `Recovery Case ${RUN_ID}`,
      caseNumber: `REC-${RUN_ID}`,
      lawyerId: lawyerA.id,
      clientId,
    },
  });
  caseId = caseRecord.id;

  const token = signAs(lawyerA);
  const upload = await request(app)
    .post(`/api/cases/${caseId}/documents/upload-url`)
    .set("Authorization", `Bearer ${token}`)
    .send({ originalName: "recovery-source.txt", mimeType: "text/plain", size: TEXT.length });
  expect(upload.status).toBe(200);
  objectKey = JSON.parse(
    Buffer.from(upload.body.uploadToken.split(".")[1], "base64url").toString("utf8")
  ).objectKey;

  const put = await fetch(upload.body.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "text/plain" },
    body: TEXT,
  });
  expect(put.ok).toBe(true);

  const complete = await request(app)
    .post(`/api/cases/${caseId}/documents/complete`)
    .set("Authorization", `Bearer ${token}`)
    .send({ uploadToken: upload.body.uploadToken });
  expect(complete.status).toBe(201);
  documentId = complete.body.document.id;
});

afterAll(async () => {
  try {
    if (documentId) await prisma.document.deleteMany({ where: { id: documentId } });
    if (objectKey) {
      try {
        await deleteStorageObject(objectKey);
      } catch {
        // Object may already be gone via document deletion paths.
      }
    }
    await prisma.case.deleteMany({ where: { id: caseId } });
    await prisma.client.deleteMany({ where: { id: clientId } });
  } finally {
    await disconnectRealDb();
  }
});

const retryUrl = () => `/api/cases/${caseId}/documents/${documentId}/intelligence/retry`;

describe("stuck PROCESSING recovery (real dev DB)", () => {
  it("refuses recovery while the processing heartbeat is fresh", async () => {
    await prisma.$executeRaw`
      UPDATE "Document" SET "status" = 'PROCESSING', "extractedText" = NULL, "updatedAt" = now()
      WHERE "id" = ${documentId}
    `;

    const res = await request(app)
      .post(retryUrl())
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("ALREADY_PROCESSING");
    const doc = await prisma.document.findUnique({ where: { id: documentId } });
    expect(doc.status).toBe("PROCESSING");
  });

  it("404s recovery attempts by another lawyer", async () => {
    await prisma.$executeRaw`
      UPDATE "Document" SET "updatedAt" = now() - interval '1 hour' WHERE "id" = ${documentId}
    `;

    const res = await request(app)
      .post(retryUrl())
      .set("Authorization", `Bearer ${signAs(lawyerB)}`);

    expect(res.status).toBe(404);
    const doc = await prisma.document.findUnique({ where: { id: documentId } });
    expect(doc.status).toBe("PROCESSING");
  });

  it("reclaims the stale job, extracts, and auto-indexes", async () => {
    const res = await request(app)
      .post(retryUrl())
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("COMPLETED");

    const doc = await prisma.document.findUnique({ where: { id: documentId } });
    expect(doc.status).toBe("COMPLETED");
    expect(String(doc.extractedText)).toContain("forty-five days");
    expect(doc.indexStatus).toBe("INDEXED");
    expect(await prisma.documentChunk.count({ where: { documentId } })).toBeGreaterThan(0);
  });
});
