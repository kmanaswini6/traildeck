import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../app.js";
import {
  disconnectRealDb,
  getLawyerFixtures,
  prisma,
  RUN_ID,
  signAs,
} from "../test-support/realDb.js";

// NOT RUN without explicit approval and two approved lawyer fixtures. Creates
// unique clients/cases, verifies safeguards, then deletes only those fixtures.
let lawyerA;
let lawyerB;
let tokenA;
let tokenB;
let clientA;
let clientB;
let caseA;
let caseB;
const caseNumber = `INT-${RUN_ID}`;

beforeAll(async () => {
  ({ lawyerA, lawyerB } = await getLawyerFixtures());
  tokenA = signAs(lawyerA);
  tokenB = signAs(lawyerB);

  const responseA = await request(app)
    .post("/api/clients")
    .set("Authorization", `Bearer ${tokenA}`)
    .send({ name: `Integration Client A ${RUN_ID}` });
  expect(responseA.status).toBe(201);
  clientA = responseA.body.client;

  const responseB = await request(app)
    .post("/api/clients")
    .set("Authorization", `Bearer ${tokenB}`)
    .send({ name: `Integration Client B ${RUN_ID}` });
  expect(responseB.status).toBe(201);
  clientB = responseB.body.client;
});

afterAll(async () => {
  try {
    const caseIds = [caseA?.id, caseB?.id].filter(Boolean);
    if (caseIds.length > 0) {
      await prisma.case.deleteMany({ where: { id: { in: caseIds } } });
    }
    const clientIds = [clientA?.id, clientB?.id].filter(Boolean);
    if (clientIds.length > 0) {
      await prisma.client.deleteMany({ where: { id: { in: clientIds } } });
    }
  } finally {
    await disconnectRealDb();
  }
});

describe("real database case isolation and CRUD", () => {
  it("creates a case for an owned client", async () => {
    const response = await request(app)
      .post("/api/cases")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ title: `Integration Case ${RUN_ID}`, caseNumber, clientId: clientA.id });
    expect(response.status).toBe(201);
    expect(response.body.case.caseNumber).toBe(caseNumber);
    expect(response.body.case.status).toBe("OPEN");
    expect(response.body.case).not.toHaveProperty("lawyerId");
    caseA = response.body.case;
  });

  it("allows the same number for another lawyer but rejects it for the same lawyer", async () => {
    const otherLawyer = await request(app)
      .post("/api/cases")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ title: `Other Lawyer Case ${RUN_ID}`, caseNumber, clientId: clientB.id });
    expect(otherLawyer.status).toBe(201);
    caseB = otherLawyer.body.case;

    const duplicate = await request(app)
      .post("/api/cases")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ title: "Duplicate", caseNumber, clientId: clientA.id });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("CASE_NUMBER_IN_USE");
  });

  it("rejects association with another lawyer's client", async () => {
    const response = await request(app)
      .post("/api/cases")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ title: "Invalid association", caseNumber: `OTHER-${RUN_ID}`, clientId: clientB.id });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("keeps case reads and search results lawyer-scoped", async () => {
    const otherProfile = await request(app)
      .get(`/api/cases/${caseA.id}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(otherProfile.status).toBe(404);

    const mine = await request(app)
      .get(`/api/cases?q=${RUN_ID}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(mine.status).toBe(200);
    expect(mine.body.data.some((record) => record.id === caseA.id)).toBe(true);
    expect(mine.body.data.some((record) => record.id === caseB.id)).toBe(false);
  });

  it("updates status and refuses reassignment to another lawyer's client", async () => {
    const statusUpdate = await request(app)
      .patch(`/api/cases/${caseA.id}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ status: "IN_PROGRESS" });
    expect(statusUpdate.status).toBe(200);
    expect(statusUpdate.body.case.status).toBe("IN_PROGRESS");

    const reassignment = await request(app)
      .patch(`/api/cases/${caseA.id}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ clientId: clientB.id });
    expect(reassignment.status).toBe(404);
  });

  it("enforces delete safeguards and removes only the created fixtures", async () => {
    const blockedClientDelete = await request(app)
      .delete(`/api/clients/${clientA.id}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(blockedClientDelete.status).toBe(409);
    expect(blockedClientDelete.body.error.code).toBe("CLIENT_HAS_CASES");

    expect((await request(app).delete(`/api/cases/${caseA.id}`).set("Authorization", `Bearer ${tokenA}`)).status).toBe(204);
    expect((await request(app).delete(`/api/cases/${caseB.id}`).set("Authorization", `Bearer ${tokenB}`)).status).toBe(204);
    expect((await request(app).delete(`/api/clients/${clientA.id}`).set("Authorization", `Bearer ${tokenA}`)).status).toBe(204);
    expect((await request(app).delete(`/api/clients/${clientB.id}`).set("Authorization", `Bearer ${tokenB}`)).status).toBe(204);
  });
});
