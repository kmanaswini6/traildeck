import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcryptjs from "bcryptjs";
import request from "supertest";
import { app } from "./app.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Phase 6.3 injection / leakage regression tests against the real dev DB.
// All payloads are inert strings; assertions prove parameterization,
// JSON-only responses, and portal field minimization. Cleans up after itself.

const SECRET_MARKER = `DO-NOT-LEAK-${RUN_ID}`;
let lawyerA;
let lawyerB;
let portalUserA;
let clientAId;
let clientBId;
let caseAId;
let caseBId;
const cleanup = { caseIds: [], clientIds: [], userIds: [] };

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;

  portalUserA = await prisma.user.create({
    data: {
      name: `Sec Portal ${RUN_ID}`,
      email: `sec-portal-${RUN_ID}@example.com`,
      passwordHash: await bcryptjs.hash("matrix-password-1", 10),
      role: "CLIENT",
    },
  });
  cleanup.userIds.push(portalUserA.id);

  const clientA = await prisma.client.create({
    data: { name: `Sec Client A ${RUN_ID}`, email: `sec-a-${RUN_ID}@example.com`, lawyerId: lawyerA.id, userId: portalUserA.id },
  });
  clientAId = clientA.id;
  cleanup.clientIds.push(clientAId);
  const clientB = await prisma.client.create({
    data: { name: `Sec Client B ${RUN_ID}`, email: `sec-b-${RUN_ID}@example.com`, lawyerId: lawyerB.id },
  });
  clientBId = clientB.id;
  cleanup.clientIds.push(clientBId);

  const caseA = await prisma.case.create({
    data: { title: `Sec Case A ${RUN_ID}`, caseNumber: `SEC-A-${RUN_ID}`, lawyerId: lawyerA.id, clientId: clientAId },
  });
  caseAId = caseA.id;
  cleanup.caseIds.push(caseAId);
  const caseB = await prisma.case.create({
    data: { title: `Sec Case B ${RUN_ID}`, caseNumber: `SEC-B-${RUN_ID}`, lawyerId: lawyerB.id, clientId: clientBId },
  });
  caseBId = caseB.id;
  cleanup.caseIds.push(caseBId);

  await prisma.document.create({
    data: {
      originalName: "sec-shared.txt",
      objectKey: `cases/${caseAId}/${randomUUID()}`,
      mimeType: "text/plain",
      size: 10,
      caseId: caseAId,
      status: "COMPLETED",
      extractedText: `EXTRACTED-SECRET-${SECRET_MARKER}`,
      aiSummary: { shortSummary: `AI-SECRET-${SECRET_MARKER}` },
      structured: {
        extractedFields: [
          { fieldName: "documentType", value: "Contract", confidence: 80, sourceExcerpt: `STRUCTURED-SECRET-${SECRET_MARKER}` },
        ],
      },
      sharedWithClient: true,
    },
  });
  await prisma.document.create({
    data: {
      originalName: "sec-b-doc.txt",
      objectKey: `cases/${caseBId}/${randomUUID()}`,
      mimeType: "text/plain",
      size: 10,
      caseId: caseBId,
      status: "COMPLETED",
      extractedText: "B lawyer private document body.",
    },
  });
});

afterAll(async () => {
  try {
    await prisma.document.deleteMany({ where: { caseId: { in: cleanup.caseIds } } });
    await prisma.hearing.deleteMany({ where: { caseId: { in: cleanup.caseIds } } });
    await prisma.case.deleteMany({ where: { id: { in: cleanup.caseIds } } });
    await prisma.client.deleteMany({ where: { id: { in: cleanup.clientIds } } });
    await prisma.user.deleteMany({ where: { id: { in: cleanup.userIds } } });
  } finally {
    await disconnectRealDb();
  }
});

describe("injection resistance (real dev DB)", () => {
  it("treats SQL-injection strings as plain search text in keyword search", async () => {
    const token = signAs(lawyerA);
    for (const q of ["' OR '1'='1", "'; DROP TABLE \"User\"; --", "%\" UNION SELECT * FROM \"User\" --"]) {
      const res = await request(app)
        .get(`/api/documents/search?q=${encodeURIComponent(q)}`)
        .set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain("sec-b-doc.txt");
    }
    // Table still exists and lawyer B's data is untouched.
    expect(await prisma.user.count({ where: { id: lawyerB.id } })).toBe(1);
  });

  it("treats injection strings as plain text in semantic search and case list", async () => {
    const token = signAs(lawyerA);
    const semantic = await request(app)
      .get(`/api/documents/semantic-search?q=${encodeURIComponent("' OR 1=1; DELETE FROM \"Case\"; --")}`)
      .set("Authorization", `Bearer ${token}`);
    expect(semantic.status).toBe(200);

    const cases = await request(app)
      .get(`/api/cases?q=${encodeURIComponent("' OR '1'='1")}`)
      .set("Authorization", `Bearer ${token}`);
    expect(cases.status).toBe(200);
    expect(cases.body.data.some((c) => c.id === caseBId)).toBe(false);
  });

  it("stores XSS payloads as inert JSON text (no HTML execution surface)", async () => {
    const token = signAs(lawyerA);
    const payload = `<script>alert(${RUN_ID})</script><img src=x onerror=alert(1)>`;
    const created = await request(app)
      .post(`/api/cases/${caseAId}/hearings`)
      .set("Authorization", `Bearer ${token}`)
      .send({ hearingDate: "2999-01-15", purpose: payload });
    expect(created.status).toBe(201);
    expect(String(created.headers["content-type"])).toContain("application/json");

    const listed = await request(app)
      .get(`/api/cases/${caseAId}/hearings`)
      .set("Authorization", `Bearer ${token}`);
    expect(listed.body.data.some((h) => h.purpose === payload)).toBe(true);
  });

  it("never leaks extracted/AI/structured secrets or storage keys through the portal", async () => {
    const res = await request(app)
      .get(`/api/portal/cases/${caseAId}`)
      .set("Authorization", `Bearer ${signAs(portalUserA)}`);
    expect(res.status).toBe(200);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain(SECRET_MARKER);
    expect(serialized).not.toContain("objectKey");
    expect(serialized).not.toContain("extractedText");
    expect(serialized).not.toContain("aiSummary");
    // Category chip is present but carries only the label.
    expect(res.body.sharedDocuments[0].category).toMatchObject({ key: "agreement" });
  });

  it("rate-limits repeated accept-invite attempts (429 after the bucket fills)", async () => {
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await request(app)
        .post("/api/auth/accept-invite")
        .send({ token: "repeated-guess-token-123456", password: "portal-password-1" });
      if (i < 10) expect(last.status).toBe(400);
    }
    expect(last.status).toBe(429);
    expect(last.body.error.code).toBe("RATE_LIMITED");
  });
});
