import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcryptjs from "bcryptjs";
import request from "supertest";
import { app } from "./app.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Phase 6.3 authorization matrix over the real dev database.
// Actors: ANON (no token), CLIENT (portal user linked to lawyer A's
// client), LAWYER_A (owner), LAWYER_B (other lawyer). Every row asserts
// the exact HTTP status per actor. Results are mirrored in docs/security.md.
//
// Note: endpoints that would trigger live Gemini calls on success paths
// (indexing a COMPLETED doc, summaries) are exercised only up to their
// authorization/validation gates here; their success paths are covered by
// pipeline/RAG suites. One semantic-search call per lawyer is live.

let lawyerA;
let lawyerB;
let clientUserA;
let clientAId;
let clientBId;
let caseAId;
let caseBId;
let sacrificialCaseAId;
let pendingDocId;
let sharedDocId;
let hearingAId;
const cleanup = { clientIds: [], caseIds: [], hearingIds: [], userIds: [] };

const ACTORS = ["anon", "client", "lawyerA", "lawyerB"];
let tokens;

function reqFor(actor, method, url) {
  let r = request(app)[method](url);
  if (actor !== "anon") r = r.set("Authorization", `Bearer ${tokens[actor]}`);
  return r;
}

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;

  clientUserA = await prisma.user.create({
    data: {
      name: `Matrix Portal ${RUN_ID}`,
      email: `matrix-portal-${RUN_ID}@example.com`,
      passwordHash: await bcryptjs.hash("matrix-password-1", 10),
      role: "CLIENT",
    },
  });
  cleanup.userIds.push(clientUserA.id);

  const clientA = await prisma.client.create({
    data: {
      name: `Matrix Client A ${RUN_ID}`,
      email: `matrix-a-${RUN_ID}@example.com`,
      lawyerId: lawyerA.id,
      userId: clientUserA.id,
    },
  });
  clientAId = clientA.id;
  cleanup.clientIds.push(clientAId);

  const clientB = await prisma.client.create({
    data: { name: `Matrix Client B ${RUN_ID}`, email: `matrix-b-${RUN_ID}@example.com`, lawyerId: lawyerB.id },
  });
  clientBId = clientB.id;
  cleanup.clientIds.push(clientBId);

  const caseA = await prisma.case.create({
    data: { title: `Matrix Case A ${RUN_ID}`, caseNumber: `MX-A-${RUN_ID}`, court: "County Court", type: "Civil", lawyerId: lawyerA.id, clientId: clientAId },
  });
  caseAId = caseA.id;
  cleanup.caseIds.push(caseAId);

  const caseB = await prisma.case.create({
    data: { title: `Matrix Case B ${RUN_ID}`, caseNumber: `MX-B-${RUN_ID}`, lawyerId: lawyerB.id, clientId: clientBId },
  });
  caseBId = caseB.id;
  cleanup.caseIds.push(caseBId);

  const sacrificial = await prisma.case.create({
    data: { title: `Matrix Sacrifice ${RUN_ID}`, caseNumber: `MX-S-${RUN_ID}`, lawyerId: lawyerA.id, clientId: clientAId },
  });
  sacrificialCaseAId = sacrificial.id;
  cleanup.caseIds.push(sacrificialCaseAId);

  const shared = await prisma.document.create({
    data: {
      originalName: "matrix-shared.txt",
      objectKey: `cases/${caseAId}/${randomUUID()}`,
      mimeType: "text/plain",
      size: 42,
      caseId: caseAId,
      status: "COMPLETED",
      extractedText: "Matrix shared body.",
      sharedWithClient: true,
    },
  });
  sharedDocId = shared.id;

  const pending = await prisma.document.create({
    data: {
      originalName: "matrix-pending.txt",
      objectKey: `cases/${caseAId}/${randomUUID()}`,
      mimeType: "text/plain",
      size: 42,
      caseId: caseAId,
      status: "PENDING",
    },
  });
  pendingDocId = pending.id;

  const hearing = await prisma.hearing.create({
    data: {
      caseId: caseAId,
      lawyerId: lawyerA.id,
      hearingDate: new Date("2999-01-15T09:00:00Z"),
      purpose: "Matrix hearing",
      court: "County Court",
      notes: "matrix secret notes",
    },
  });
  hearingAId = hearing.id;
  cleanup.hearingIds.push(hearingAId);

  tokens = {
    client: signAs(clientUserA),
    lawyerA: signAs(lawyerA),
    lawyerB: signAs(lawyerB),
  };
});

afterAll(async () => {
  try {
    await prisma.document.deleteMany({ where: { caseId: { in: cleanup.caseIds } } });
    await prisma.hearing.deleteMany({ where: { caseId: { in: cleanup.caseIds } } });
    await prisma.missingDocumentDismissal.deleteMany({ where: { caseId: { in: cleanup.caseIds } } });
    await prisma.case.deleteMany({ where: { id: { in: cleanup.caseIds } } });
    await prisma.client.deleteMany({ where: { id: { in: cleanup.clientIds } } });
    await prisma.user.deleteMany({ where: { id: { in: cleanup.userIds } } });
  } finally {
    await disconnectRealDb();
  }
});

// [label, method, url, body?, expected {anon, client, lawyerA, lawyerB}, after?(res)]
const MATRIX = [
  ["GET /health", "get", "/health", null, { anon: 200, client: 200, lawyerA: 200, lawyerB: 200 }],
  ["GET /api/clients", "get", "/api/clients", null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 200 }],
  ["GET /api/clients/:id (A's)", "get", () => `/api/clients/${clientAId}`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["GET /api/cases", "get", "/api/cases", null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 200 }],
  ["GET /api/cases/:id (A's)", "get", () => `/api/cases/${caseAId}`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["DELETE /api/cases/:sacrifice (A's)", "delete", () => `/api/cases/${sacrificialCaseAId}`, null, { anon: 401, client: 403, lawyerA: 204, lawyerB: 404 }],
  ["GET hearings (A's case)", "get", () => `/api/cases/${caseAId}/hearings`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["GET intelligence (A's)", "get", () => `/api/cases/${caseAId}/intelligence`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["GET timeline (A's)", "get", () => `/api/cases/${caseAId}/timeline`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["GET report (A's)", "get", () => `/api/cases/${caseAId}/report`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["GET missing-documents (A's)", "get", () => `/api/cases/${caseAId}/missing-documents`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["POST ask (A's, none indexed)", "post", () => `/api/cases/${caseAId}/ask`, { question: "When is the deadline?" }, { anon: 401, client: 403, lawyerA: 409, lawyerB: 404 }],
  ["GET ask history (A's)", "get", () => `/api/cases/${caseAId}/ask/history`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["POST index pending doc (A's)", "post", () => `/api/cases/${caseAId}/documents/${pendingDocId}/index`, null, { anon: 401, client: 403, lawyerA: 409, lawyerB: 404 }],
  ["POST process pending doc (A's)", "post", () => `/api/cases/${caseAId}/documents/${pendingDocId}/process`, null, { lawyerA: 200 }],
  ["GET extraction-status (A's)", "get", () => `/api/cases/${caseAId}/documents/${pendingDocId}/extraction-status`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["PATCH sharing (A's shared doc)", "patch", () => `/api/cases/${caseAId}/documents/${sharedDocId}/sharing`, { sharedWithClient: true }, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["POST dismiss missing (A's)", "post", () => `/api/cases/${caseAId}/missing-documents/court_filing/dismiss`, null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 404 }],
  ["GET dashboard", "get", "/api/dashboard", null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 200 }],
  ["GET keyword search", "get", "/api/documents/search?q=matrix", null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 200 }],
  ["GET semantic search", "get", "/api/documents/semantic-search?q=matrix+gate", null, { anon: 401, client: 403, lawyerA: 200, lawyerB: 200 }],
  ["GET portal cases", "get", "/api/portal/cases", null, { anon: 401, client: 200, lawyerA: 403, lawyerB: 403 }],
  ["GET portal case (client's own)", "get", () => `/api/portal/cases/${caseAId}`, null, { anon: 401, client: 200, lawyerA: 403, lawyerB: 403 }],
  ["GET portal download shared", "get", () => `/api/portal/cases/${caseAId}/documents/${sharedDocId}/download`, null, { anon: 401, client: 200, lawyerA: 403, lawyerB: 403 }],
  ["POST accept-invite (bad token)", "post", "/api/auth/accept-invite", { token: "invalid-token-value-123", password: "portal-password-1" }, { anon: 400, client: 400, lawyerA: 400, lawyerB: 400 }],
];

describe("authorization matrix (real dev DB)", () => {
  for (const [label, method, url, body, expected] of MATRIX) {
    it(label, async () => {
      for (const actor of ACTORS) {
        if (!(actor in expected)) continue;
        const path = typeof url === "function" ? url() : url;
        let req = reqFor(actor, method, path);
        if (body) req = req.send(body);
        const res = await req;
        expect([label, actor, res.status], `${label} as ${actor}`).toEqual([
          label,
          actor,
          expected[actor],
        ]);
      }
    });
  }

  it("POST /api/clients creates only for lawyers with token-scoped lawyerId", async () => {
    const anon = await request(app).post("/api/clients").send({ name: "X", email: `x-${RUN_ID}@example.com` });
    expect(anon.status).toBe(401);
    const asClient = await reqFor("client", "post", "/api/clients").send({ name: "X", email: `x-${RUN_ID}@example.com` });
    expect(asClient.status).toBe(403);

    const created = await reqFor("lawyerA", "post", "/api/clients")
      .send({ name: "Matrix Created", email: `matrix-created-${RUN_ID}@example.com`, lawyerId: lawyerB.id });
    expect(created.status).toBe(201);
    cleanup.clientIds.push(created.body.client.id);
    const stored = await prisma.client.findUnique({ where: { id: created.body.client.id } });
    expect(stored.lawyerId).toBe(lawyerA.id);
  });

  it("POST /api/cases rejects clientId owned by another lawyer for B", async () => {
    const res = await reqFor("lawyerB", "post", "/api/cases")
      .send({ title: "Matrix", caseNumber: `MX-X-${RUN_ID}`, clientId: clientAId });
    expect(res.status).toBe(404);
  });
});
