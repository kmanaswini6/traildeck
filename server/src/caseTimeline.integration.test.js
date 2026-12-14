import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Real dev-DB timeline integration. Requires migrations through
// 20261219120000_add_hearings. Writes only RUN_ID records.

let lawyerA;
let lawyerB;
let caseAId;
let caseBId;
let clientAId;
let clientBId;
let documentId;

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;

  const clientA = await prisma.client.create({
    data: { name: `Timeline Client A ${RUN_ID}`, lawyerId: lawyerA.id },
  });
  clientAId = clientA.id;
  const caseA = await prisma.case.create({
    data: { title: `Timeline Case A ${RUN_ID}`, caseNumber: `TL-A-${RUN_ID}`, lawyerId: lawyerA.id, clientId: clientAId },
  });
  caseAId = caseA.id;

  const clientB = await prisma.client.create({
    data: { name: `Timeline Client B ${RUN_ID}`, lawyerId: lawyerB.id },
  });
  clientBId = clientB.id;
  const caseB = await prisma.case.create({
    data: { title: `Timeline Case B ${RUN_ID}`, caseNumber: `TL-B-${RUN_ID}`, lawyerId: lawyerB.id, clientId: clientBId },
  });
  caseBId = caseB.id;

  const doc = await prisma.document.create({
    data: {
      originalName: "timeline-source.txt",
      objectKey: `cases/${caseAId}/${randomUUID()}`,
      mimeType: "text/plain",
      size: 200,
      caseId: caseAId,
      status: "COMPLETED",
      extractedText: "The filing deadline is 2026-03-03 per the agreement.",
      structured: {
        extractionMethod: "heuristic",
        extractedFields: [
          { fieldName: "importantDates", value: "2026-03-03", sourceExcerpt: "deadline is 2026-03-03", confidence: 90 },
        ],
      },
    },
  });
  documentId = doc.id;

  const tokenA = signAs(lawyerA);
  const past = await request(app)
    .post(`/api/cases/${caseAId}/hearings`)
    .set("Authorization", `Bearer ${tokenA}`)
    .send({ hearingDate: "2020-05-01", purpose: "Initial hearing" });
  expect(past.status).toBe(201);
  const future = await request(app)
    .post(`/api/cases/${caseAId}/hearings`)
    .set("Authorization", `Bearer ${tokenA}`)
    .send({ hearingDate: "2999-01-15T09:00:00Z", purpose: "Trial", court: "County Court" });
  expect(future.status).toBe(201);
});

afterAll(async () => {
  try {
    await prisma.document.deleteMany({ where: { id: documentId } });
    await prisma.hearing.deleteMany({ where: { caseId: { in: [caseAId, caseBId] } } });
    await prisma.case.deleteMany({ where: { id: { in: [caseAId, caseBId] } } });
    await prisma.client.deleteMany({ where: { id: { in: [clientAId, clientBId] } } });
  } finally {
    await disconnectRealDb();
  }
});

describe("GET /timeline (real dev DB)", () => {
  it("returns ordered events from all four sources with correct origins", async () => {
    const res = await request(app)
      .get(`/api/cases/${caseAId}/timeline`)
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);

    expect(res.status).toBe(200);
    const types = res.body.events.map((e) => e.type);
    expect(types).toContain("case_created");
    expect(types).toContain("document_uploaded");
    expect(types).toContain("extracted_date");
    expect(types.filter((t) => t === "hearing")).toHaveLength(2);

    const dates = res.body.events.map((e) => new Date(e.date).getTime());
    expect([...dates].sort((a, b) => a - b)).toEqual(dates);

    const extracted = res.body.events.find((e) => e.type === "extracted_date");
    expect(extracted.origin).toBe("document");
    expect(extracted.note).toBe("Extracted, verify");
    expect(extracted.target).toEqual({ kind: "document", documentId });

    const hearings = res.body.events.filter((e) => e.type === "hearing");
    expect(hearings.map((h) => h.upcoming)).toEqual([false, true]);

    expect(JSON.stringify(res.body)).not.toContain("lawyerId");
    expect(JSON.stringify(res.body)).not.toContain(lawyerA.id);
  });

  it("new hearings appear in the timeline after creation", async () => {
    const before = await request(app)
      .get(`/api/cases/${caseBId}/timeline`)
      .set("Authorization", `Bearer ${signAs(lawyerB)}`);
    expect(before.body.events.filter((e) => e.type === "hearing")).toHaveLength(0);

    const created = await request(app)
      .post(`/api/cases/${caseBId}/hearings`)
      .set("Authorization", `Bearer ${signAs(lawyerB)}`)
      .send({ hearingDate: "2999-06-01", purpose: "Case management" });
    expect(created.status).toBe(201);

    const after = await request(app)
      .get(`/api/cases/${caseBId}/timeline`)
      .set("Authorization", `Bearer ${signAs(lawyerB)}`);
    const hearings = after.body.events.filter((e) => e.type === "hearing");
    expect(hearings).toHaveLength(1);
    expect(hearings[0].target.hearingId).toBe(created.body.hearing.id);
  });

  it("empty case yields only case_created; cross-lawyer is 404", async () => {
    const empty = await prisma.case.create({
      data: {
        title: `Timeline Empty ${RUN_ID}`,
        caseNumber: `TL-E-${RUN_ID}`,
        lawyerId: lawyerA.id,
        clientId: clientAId,
      },
    });
    try {
      const res = await request(app)
        .get(`/api/cases/${empty.id}/timeline`)
        .set("Authorization", `Bearer ${signAs(lawyerA)}`);
      expect(res.status).toBe(200);
      expect(res.body.events.map((e) => e.type)).toEqual(["case_created"]);

      const cross = await request(app)
        .get(`/api/cases/${caseAId}/timeline`)
        .set("Authorization", `Bearer ${signAs(lawyerB)}`);
      expect(cross.status).toBe(404);
    } finally {
      await prisma.case.delete({ where: { id: empty.id } });
    }
  });
});
