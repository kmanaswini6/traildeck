import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Real dev-DB dashboard + missing-documents integration. Requires
// migrations through 20261220120000. Writes only RUN_ID records.

let lawyerA;
let lawyerB;
let clientAId;
let clientBId;
let caseAId;
let caseBId;
let agreementDocId;

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;

  const clientA = await prisma.client.create({
    data: { name: `Dashboard Client A ${RUN_ID}`, lawyerId: lawyerA.id },
  });
  clientAId = clientA.id;
  const caseA = await prisma.case.create({
    data: {
      title: `Dashboard Case A ${RUN_ID}`,
      caseNumber: `DASH-A-${RUN_ID}`,
      type: "Civil",
      lawyerId: lawyerA.id,
      clientId: clientAId,
    },
  });
  caseAId = caseA.id;

  const clientB = await prisma.client.create({
    data: { name: `Dashboard Client B ${RUN_ID}`, lawyerId: lawyerB.id },
  });
  clientBId = clientB.id;
  const caseB = await prisma.case.create({
    data: {
      title: `Dashboard Case B ${RUN_ID}`,
      caseNumber: `DASH-B-${RUN_ID}`,
      type: "Civil",
      lawyerId: lawyerB.id,
      clientId: clientBId,
    },
  });
  caseBId = caseB.id;

  const agreement = await prisma.document.create({
    data: {
      originalName: "services-agreement.txt",
      objectKey: `cases/${caseAId}/${randomUUID()}`,
      mimeType: "text/plain",
      size: 120,
      caseId: caseAId,
      status: "COMPLETED",
      structured: {
        extractedFields: [
          { fieldName: "documentType", value: "Agreement", confidence: 80, sourceExcerpt: "agreement" },
        ],
      },
    },
  });
  agreementDocId = agreement.id;

  await prisma.hearing.create({
    data: {
      caseId: caseAId,
      lawyerId: lawyerA.id,
      hearingDate: new Date("2999-01-15T09:00:00Z"),
      purpose: "Dashboard hearing",
      court: "County Court",
    },
  });

  await prisma.chatMessage.createMany({
    data: [
      { caseId: caseAId, lawyerId: lawyerA.id, role: "USER", content: "When is the deadline?" },
      {
        caseId: caseAId,
        lawyerId: lawyerA.id,
        role: "ASSISTANT",
        content: "Thirty days after signing, per the agreement.",
        sources: [],
      },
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

describe("dashboard + missing documents (real dev DB)", () => {
  it("returns lawyer-scoped counts, upcoming hearing, recent activity, and missing summaries", async () => {
    const res = await request(app)
      .get("/api/dashboard")
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);

    expect(res.status).toBe(200);
    expect(res.body.counts.cases).toBeGreaterThanOrEqual(1);
    expect(res.body.counts.clients).toBeGreaterThanOrEqual(1);
    expect(res.body.counts.documents).toBeGreaterThanOrEqual(1);

    const hearing = res.body.upcomingHearings.find((h) => h.caseId === caseAId);
    expect(hearing).toBeTruthy();
    expect(hearing.caseTitle).toContain("Dashboard Case A");

    expect(res.body.recentCases.some((c) => c.id === caseAId)).toBe(true);
    expect(res.body.recentDocuments.some((d) => d.id === agreementDocId)).toBe(true);
    expect(res.body.recentAiActivity.some((m) => m.snippet.includes("Thirty days"))).toBe(true);

    const missing = res.body.potentiallyMissing.find((m) => m.caseId === caseAId);
    expect(missing).toBeTruthy();
    expect(missing.missing.map((m) => m.category)).toEqual(["court_filing"]);

    // Other lawyer's case never leaks into A's dashboard.
    expect(JSON.stringify(res.body)).not.toContain(caseBId);
    expect(JSON.stringify(res.body)).not.toContain(lawyerA.id);
  });

  it("isolates dashboard data for lawyer B", async () => {
    const res = await request(app)
      .get("/api/dashboard")
      .set("Authorization", `Bearer ${signAs(lawyerB)}`);

    expect(res.status).toBe(200);
    expect(res.body.upcomingHearings.some((h) => h.caseId === caseAId)).toBe(false);
    expect(res.body.recentAiActivity.some((m) => m.caseId === caseAId)).toBe(false);
    expect(res.body.potentiallyMissing.some((m) => m.caseId === caseAId)).toBe(false);
    // B's empty Civil case expects agreement + court_filing.
    const missingB = res.body.potentiallyMissing.find((m) => m.caseId === caseBId);
    expect(missingB.missing.map((m) => m.category)).toEqual(["agreement", "court_filing"]);
  });

  it("missing-documents lifecycle: present, recalculated on add, dismiss/undismiss", async () => {
    const tokenA = signAs(lawyerA);

    const initial = await request(app)
      .get(`/api/cases/${caseAId}/missing-documents`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(initial.status).toBe(200);
    expect(initial.body.label).toBe(
      "Potentially missing document based on configured expectations."
    );
    expect(initial.body.missing.map((m) => m.category)).toEqual(["court_filing"]);

    // Adding a court_filing document recalculates immediately.
    const filing = await prisma.document.create({
      data: {
        originalName: "complaint.pdf",
        objectKey: `cases/${caseAId}/${randomUUID()}`,
        mimeType: "application/pdf",
        size: 99,
        caseId: caseAId,
        status: "COMPLETED",
        structured: {
          extractedFields: [
            { fieldName: "documentType", value: "Complaint", confidence: 80, sourceExcerpt: "complaint" },
          ],
        },
      },
    });
    try {
      const afterAdd = await request(app)
        .get(`/api/cases/${caseAId}/missing-documents`)
        .set("Authorization", `Bearer ${tokenA}`);
      expect(afterAdd.body.missing).toEqual([]);
      expect(afterAdd.body.expected.every((e) => e.present)).toBe(true);

      // Removing it brings the indicator back.
      await prisma.document.delete({ where: { id: filing.id } });
      const afterRemove = await request(app)
        .get(`/api/cases/${caseAId}/missing-documents`)
        .set("Authorization", `Bearer ${tokenA}`);
      expect(afterRemove.body.missing.map((m) => m.category)).toEqual(["court_filing"]);
    } catch (err) {
      await prisma.document.deleteMany({ where: { id: filing.id } });
      throw err;
    }

    // Dismiss, verify excluded, undismiss, verify restored.
    const dismissed = await request(app)
      .post(`/api/cases/${caseAId}/missing-documents/court_filing/dismiss`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(dismissed.status).toBe(200);

    const afterDismiss = await request(app)
      .get(`/api/cases/${caseAId}/missing-documents`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(afterDismiss.body.missing).toEqual([]);
    expect(
      afterDismiss.body.expected.find((e) => e.category === "court_filing").dismissed
    ).toBe(true);

    const undismissed = await request(app)
      .delete(`/api/cases/${caseAId}/missing-documents/court_filing/dismiss`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(undismissed.status).toBe(204);

    const afterUndismiss = await request(app)
      .get(`/api/cases/${caseAId}/missing-documents`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(afterUndismiss.body.missing.map((m) => m.category)).toEqual(["court_filing"]);
  });

  it("404s missing-documents for another lawyer", async () => {
    const res = await request(app)
      .get(`/api/cases/${caseAId}/missing-documents`)
      .set("Authorization", `Bearer ${signAs(lawyerB)}`);
    expect(res.status).toBe(404);

    const dismissCross = await request(app)
      .post(`/api/cases/${caseAId}/missing-documents/court_filing/dismiss`)
      .set("Authorization", `Bearer ${signAs(lawyerB)}`);
    expect(dismissCross.status).toBe(404);
  });
});
