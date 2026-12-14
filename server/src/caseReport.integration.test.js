import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Real dev-DB case-report integration. Requires migrations through
// 20261220120000. Writes only RUN_ID records.

let lawyerA;
let lawyerB;
let caseAId;
let caseBId;
let clientAId;
let clientBId;

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;

  const clientA = await prisma.client.create({
    data: { name: `Report Client A ${RUN_ID}`, email: `report-a-${RUN_ID}@example.com`, lawyerId: lawyerA.id },
  });
  clientAId = clientA.id;
  const caseA = await prisma.case.create({
    data: {
      title: `Report Case A ${RUN_ID}`,
      caseNumber: `REP-A-${RUN_ID}`,
      type: "Civil",
      court: "County Court",
      lawyerId: lawyerA.id,
      clientId: clientAId,
    },
  });
  caseAId = caseA.id;

  const clientB = await prisma.client.create({
    data: { name: `Report Client B ${RUN_ID}`, lawyerId: lawyerB.id },
  });
  clientBId = clientB.id;
  const caseB = await prisma.case.create({
    data: {
      title: `Report Case B ${RUN_ID}`,
      caseNumber: `REP-B-${RUN_ID}`,
      type: "Civil",
      lawyerId: lawyerB.id,
      clientId: clientBId,
    },
  });
  caseBId = caseB.id;

  await prisma.document.create({
    data: {
      originalName: "report-contract.txt",
      objectKey: `cases/${caseAId}/${randomUUID()}`,
      mimeType: "text/plain",
      size: 200,
      caseId: caseAId,
      status: "COMPLETED",
      indexStatus: "INDEXED",
      extractedText: "The filing deadline is 2026-03-03 per the contract.",
      structured: {
        extractedFields: [
          { fieldName: "documentType", value: "Contract", confidence: 80, sourceExcerpt: "contract" },
          { fieldName: "importantDates", value: "2026-03-03", confidence: 90, sourceExcerpt: "deadline is 2026-03-03" },
        ],
      },
      aiSummary: { shortSummary: "A signed contract.", detailedSummary: "Contract details.", importantFacts: [], importantDates: [] },
    },
  });

  await prisma.hearing.create({
    data: {
      caseId: caseAId,
      lawyerId: lawyerA.id,
      hearingDate: new Date("2999-01-15T09:00:00Z"),
      purpose: "Trial",
      court: "County Court",
    },
  });

  await prisma.chatMessage.createMany({
    data: [
      { caseId: caseAId, lawyerId: lawyerA.id, role: "USER", content: "When is the deadline?" },
      { caseId: caseAId, lawyerId: lawyerA.id, role: "ASSISTANT", content: "2026-03-03.", sources: [] },
    ],
  });
});

afterAll(async () => {
  try {
    await prisma.document.deleteMany({ where: { caseId: { in: [caseAId, caseBId] } } });
    await prisma.hearing.deleteMany({ where: { caseId: { in: [caseAId, caseBId] } } });
    await prisma.case.deleteMany({ where: { id: { in: [caseAId, caseBId] } } });
    await prisma.client.deleteMany({ where: { id: { in: [clientAId, clientBId] } } });
  } finally {
    await disconnectRealDb();
  }
});

describe("GET /report (real dev DB)", () => {
  it("contains case, client, documents, hearings, timeline, missing, and AI activity", async () => {
    const res = await request(app)
      .get(`/api/cases/${caseAId}/report`)
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);

    expect(res.status).toBe(200);
    expect(res.body.case.caseNumber).toBe(`REP-A-${RUN_ID}`);
    expect(res.body.client.name).toContain("Report Client A");
    expect(res.body.documents).toHaveLength(1);
    expect(res.body.documents[0].summary.shortSummary).toBe("A signed contract.");
    expect(res.body.hearings).toHaveLength(1);
    expect(res.body.hearings[0].upcoming).toBe(true);
    expect(res.body.importantDates.some((d) => d.date === "2026-03-03" && d.origin === "document")).toBe(true);
    expect(res.body.timeline.map((e) => e.type)).toContain("extracted_date");
    expect(res.body.missingDocuments.missing.map((m) => m.category)).toEqual(["court_filing"]);
    expect(res.body.aiActivity.map((m) => m.role)).toEqual(["USER", "ASSISTANT"]);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("lawyerId");
    expect(serialized).not.toContain(lawyerA.id);
  });

  it("404s for another lawyer", async () => {
    const res = await request(app)
      .get(`/api/cases/${caseAId}/report`)
      .set("Authorization", `Bearer ${signAs(lawyerB)}`);
    expect(res.status).toBe(404);
  });
});
