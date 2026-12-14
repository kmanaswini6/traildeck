import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Real dev-database hearings integration. Requires migration
// 20261219120000_add_hearings. Writes only RUN_ID records, cleaned in afterAll.

let lawyerA;
let lawyerB;
let clientAId;
let clientBId;
let caseAId;
let caseBId;
let hearingPastId;
let hearingFutureId;

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;

  const clientA = await prisma.client.create({
    data: { name: `Hearings Client A ${RUN_ID}`, lawyerId: lawyerA.id },
  });
  clientAId = clientA.id;
  const caseA = await prisma.case.create({
    data: {
      title: `Hearings Case A ${RUN_ID}`,
      caseNumber: `HEAR-A-${RUN_ID}`,
      lawyerId: lawyerA.id,
      clientId: clientAId,
    },
  });
  caseAId = caseA.id;

  const clientB = await prisma.client.create({
    data: { name: `Hearings Client B ${RUN_ID}`, lawyerId: lawyerB.id },
  });
  clientBId = clientB.id;
  const caseB = await prisma.case.create({
    data: {
      title: `Hearings Case B ${RUN_ID}`,
      caseNumber: `HEAR-B-${RUN_ID}`,
      lawyerId: lawyerB.id,
      clientId: clientBId,
    },
  });
  caseBId = caseB.id;
});

afterAll(async () => {
  try {
    await prisma.hearing.deleteMany({ where: { lawyerId: { in: [lawyerA.id, lawyerB.id] }, caseId: { in: [caseAId, caseBId] } } });
    await prisma.case.deleteMany({ where: { id: { in: [caseAId, caseBId] } } });
    await prisma.client.deleteMany({ where: { id: { in: [clientAId, clientBId] } } });
  } finally {
    await disconnectRealDb();
  }
});

describe("hearings API (real dev DB)", () => {
  it("creates hearings (past allowed), lists sorted with filters", async () => {
    const tokenA = signAs(lawyerA);

    const past = await request(app)
      .post(`/api/cases/${caseAId}/hearings`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ hearingDate: "2020-05-01", purpose: "Initial hearing" });
    expect(past.status).toBe(201);
    expect(past.body.hearing.status).toBe("SCHEDULED");
    expect(past.body.hearing.lawyerId).toBe(lawyerA.id);
    hearingPastId = past.body.hearing.id;

    const future = await request(app)
      .post(`/api/cases/${caseAId}/hearings`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        hearingDate: "2999-01-15T09:00:00Z",
        court: "County Court",
        purpose: "Trial",
        notes: "Bring exhibits.",
      });
    expect(future.status).toBe(201);
    hearingFutureId = future.body.hearing.id;

    const all = await request(app)
      .get(`/api/cases/${caseAId}/hearings`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(all.status).toBe(200);
    expect(all.body.data.map((h) => h.id)).toEqual([hearingPastId, hearingFutureId]);

    const upcoming = await request(app)
      .get(`/api/cases/${caseAId}/hearings?when=upcoming`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(upcoming.body.data.map((h) => h.id)).toEqual([hearingFutureId]);

    const pastOnly = await request(app)
      .get(`/api/cases/${caseAId}/hearings?when=past`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(pastOnly.body.data.map((h) => h.id)).toEqual([hearingPastId]);
  });

  it("updates status/purpose via PATCH", async () => {
    const res = await request(app)
      .patch(`/api/cases/${caseAId}/hearings/${hearingFutureId}`)
      .set("Authorization", `Bearer ${signAs(lawyerA)}`)
      .send({ status: "ADJOURNED", purpose: "Trial (adjourned)" });

    expect(res.status).toBe(200);
    expect(res.body.hearing.status).toBe("ADJOURNED");
    expect(res.body.hearing.purpose).toBe("Trial (adjourned)");
  });

  it("blocks case deletion with CASE_HAS_HEARINGS and does not cascade", async () => {
    const res = await request(app)
      .delete(`/api/cases/${caseAId}`)
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CASE_HAS_HEARINGS");
    expect(await prisma.case.count({ where: { id: caseAId } })).toBe(1);
    expect(await prisma.hearing.count({ where: { caseId: caseAId } })).toBe(2);
  });

  it("isolates hearings across lawyers and cases", async () => {
    const tokenB = signAs(lawyerB);

    const crossList = await request(app)
      .get(`/api/cases/${caseAId}/hearings`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(crossList.status).toBe(404);

    const crossPatch = await request(app)
      .patch(`/api/cases/${caseBId}/hearings/${hearingFutureId}`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ status: "CANCELLED" });
    expect(crossPatch.status).toBe(404);

    const crossDelete = await request(app)
      .delete(`/api/cases/${caseAId}/hearings/${hearingFutureId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(crossDelete.status).toBe(404);

    const bList = await request(app)
      .get(`/api/cases/${caseBId}/hearings`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(bList.status).toBe(200);
    expect(bList.body.data).toEqual([]);
  });

  it("deletes hearings and then allows case deletion", async () => {
    const tokenA = signAs(lawyerA);

    expect(
      (await request(app)
        .delete(`/api/cases/${caseAId}/hearings/${hearingPastId}`)
        .set("Authorization", `Bearer ${tokenA}`)).status
    ).toBe(204);
    expect(
      (await request(app)
        .delete(`/api/cases/${caseAId}/hearings/${hearingFutureId}`)
        .set("Authorization", `Bearer ${tokenA}`)).status
    ).toBe(204);

    const gone = await request(app)
      .delete(`/api/cases/${caseAId}/hearings/${hearingFutureId}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(gone.status).toBe(404);

    expect(
      (await request(app).delete(`/api/cases/${caseAId}`).set("Authorization", `Bearer ${tokenA}`)).status
    ).toBe(204);
  });
});
