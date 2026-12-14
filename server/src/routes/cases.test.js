import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";
process.env.JWT_EXPIRES_IN = "1h";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    client: { findFirst: vi.fn() },
    hearing: { count: vi.fn() },
    task: { count: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { Prisma } from "@prisma/client";
import { app } from "../app.js";
import { prisma } from "../prisma.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerAToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const lawyerBToken = jwt.sign({ sub: "lawyer-b", role: "LAWYER" }, TEST_SECRET);
const clientRoleToken = jwt.sign({ sub: "user-9", role: "CLIENT" }, TEST_SECRET);

const clientId = "11111111-1111-4111-8111-111111111111";
const otherClientId = "33333333-3333-4333-8333-333333333333";
const baseCase = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Demo Case",
  caseNumber: "DEMO-001",
  court: "Demo County Court",
  type: "Civil",
  opposingParty: "Opposing Party",
  status: "OPEN",
  clientId,
  createdAt: new Date("2026-10-13T00:00:00.000Z"),
  updatedAt: new Date("2026-10-13T00:00:00.000Z"),
  client: { id: clientId, name: "Ava Client", email: "ava@example.com", phone: null },
};
const CASE_KEYS = [
  "caseNumber", "client", "clientId", "court", "createdAt", "id",
  "opposingParty", "status", "title", "type", "updatedAt",
];
const createBody = { title: "Demo Case", caseNumber: "DEMO-001", clientId };

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(typeof res.body.error.message).toBe("string");
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

function knownError(code) {
  return new Prisma.PrismaClientKnownRequestError("mocked case database error", {
    code,
    clientVersion: "6.19.0",
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: "LAWYER" })
  );
  prisma.hearing.count.mockResolvedValue(0);
  prisma.task.count.mockResolvedValue(0);
  prisma.auditLog.create.mockResolvedValue({});
});

describe("POST /api/cases", () => {
  it("creates a case for the token lawyer and returns safe fields", async () => {
    prisma.client.findFirst.mockResolvedValue({ id: clientId });
    prisma.case.create.mockResolvedValue(baseCase);

    const res = await request(app)
      .post("/api/cases")
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ ...createBody, lawyerId: "lawyer-evil" });

    expect(res.status).toBe(201);
    expect(Object.keys(res.body.case).sort()).toEqual(CASE_KEYS);
    expect(prisma.client.findFirst.mock.calls[0][0].where).toEqual({ id: clientId, lawyerId: "lawyer-a" });
    expect(prisma.case.create.mock.calls[0][0].data.lawyerId).toBe("lawyer-a");
  });

  it("defaults optional fields to null and status to OPEN", async () => {
    prisma.client.findFirst.mockResolvedValue({ id: clientId });
    prisma.case.create.mockResolvedValue(baseCase);

    await request(app).post("/api/cases").set("Authorization", `Bearer ${lawyerAToken}`).send(createBody);

    expect(prisma.case.create.mock.calls[0][0].data).toEqual({
      title: "Demo Case",
      caseNumber: "DEMO-001",
      clientId,
      court: null,
      type: null,
      opposingParty: null,
      status: "OPEN",
      lawyerId: "lawyer-a",
    });
  });

  it("returns 404 when the associated client is not owned by the lawyer", async () => {
    prisma.client.findFirst.mockResolvedValue(null);

    const res = await request(app).post("/api/cases").set("Authorization", `Bearer ${lawyerAToken}`).send(createBody);

    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.case.create).not.toHaveBeenCalled();
  });

  it("returns 409 CASE_NUMBER_IN_USE on a duplicate case number", async () => {
    prisma.client.findFirst.mockResolvedValue({ id: clientId });
    prisma.case.create.mockRejectedValue(knownError("P2002"));

    const res = await request(app).post("/api/cases").set("Authorization", `Bearer ${lawyerAToken}`).send(createBody);

    expectErrorShape(res, 409, "CASE_NUMBER_IN_USE");
  });

  it.each([
    ["missing title", { caseNumber: "DEMO-001", clientId }],
    ["bad client id", { title: "Demo", caseNumber: "DEMO-001", clientId: "bad" }],
    ["bad status", { ...createBody, status: "ARCHIVED" }],
  ])("returns 400 for %s", async (_label, body) => {
    const res = await request(app).post("/api/cases").set("Authorization", `Bearer ${lawyerAToken}`).send(body);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
    expect(prisma.case.create).not.toHaveBeenCalled();
  });

  it("returns 401 with no token and 403 for a CLIENT role", async () => {
    const unauthenticated = await request(app).post("/api/cases").send(createBody);
    expectErrorShape(unauthenticated, 401, "UNAUTHENTICATED");

    const forbidden = await request(app).post("/api/cases").set("Authorization", `Bearer ${clientRoleToken}`).send(createBody);
    expectErrorShape(forbidden, 403, "FORBIDDEN");
    expect(prisma.case.create).not.toHaveBeenCalled();
  });
});

describe("GET /api/cases", () => {
  it("uses lawyer scope, default pagination, and deterministic sorting", async () => {
    prisma.case.findMany.mockResolvedValue([]);
    prisma.case.count.mockResolvedValue(0);

    const res = await request(app).get("/api/cases").set("Authorization", `Bearer ${lawyerAToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [], page: 1, pageSize: 20, total: 0, totalPages: 1 });
    const args = prisma.case.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ lawyerId: "lawyer-a" });
    expect(args.skip).toBe(0);
    expect(args.take).toBe(20);
    expect(args.orderBy).toEqual([{ createdAt: "desc" }, { id: "asc" }]);
    expect(prisma.case.count.mock.calls[0][0]).toEqual({ where: { lawyerId: "lawyer-a" } });
  });

  it("keeps search separate from lawyerId and combines status and client filters", async () => {
    prisma.case.findMany.mockResolvedValue([]);
    prisma.case.count.mockResolvedValue(0);

    await request(app)
      .get(`/api/cases?q=demo&status=OPEN&clientId=${clientId}`)
      .set("Authorization", `Bearer ${lawyerAToken}`);

    const where = prisma.case.findMany.mock.calls[0][0].where;
    expect(where.lawyerId).toBe("lawyer-a");
    expect(where.status).toBe("OPEN");
    expect(where.clientId).toBe(clientId);
    expect(where.OR).toHaveLength(5);
    expect(where.OR).not.toContainEqual(expect.objectContaining({ lawyerId: expect.anything() }));
  });

  it.each([
    ["page=0"],
    ["pageSize=101"],
    ["pageSize=abc"],
    ["sortBy=title"],
    ["status=ARCHIVED"],
    ["clientId=bad"],
  ])("returns 400 for invalid query %s", async (query) => {
    const res = await request(app).get(`/api/cases?${query}`).set("Authorization", `Bearer ${lawyerAToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
    expect(prisma.case.findMany).not.toHaveBeenCalled();
  });

  it("applies allowlisted sorting with an id tie-breaker", async () => {
    prisma.case.findMany.mockResolvedValue([]);
    prisma.case.count.mockResolvedValue(45);

    const res = await request(app).get("/api/cases?sortBy=caseNumber&order=asc&page=2").set("Authorization", `Bearer ${lawyerAToken}`);

    expect(res.body.totalPages).toBe(3);
    expect(prisma.case.findMany.mock.calls[0][0].orderBy).toEqual([{ caseNumber: "asc" }, { id: "asc" }]);
    expect(prisma.case.findMany.mock.calls[0][0].skip).toBe(20);
  });
});

describe("GET /api/cases/:id", () => {
  it("reads by id and lawyerId and returns the associated client", async () => {
    prisma.case.findFirst.mockResolvedValue(baseCase);

    const res = await request(app).get(`/api/cases/${baseCase.id}`).set("Authorization", `Bearer ${lawyerAToken}`);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body.case).sort()).toEqual(CASE_KEYS);
    expect(res.body.case.client.name).toBe("Ava Client");
    expect(prisma.case.findFirst.mock.calls[0][0].where).toEqual({ id: baseCase.id, lawyerId: "lawyer-a" });
  });

  it("returns 404 for missing and other-lawyer records", async () => {
    prisma.case.findFirst.mockResolvedValue(null);

    const missing = await request(app).get(`/api/cases/${baseCase.id}`).set("Authorization", `Bearer ${lawyerAToken}`);
    expectErrorShape(missing, 404, "NOT_FOUND");

    const other = await request(app).get(`/api/cases/${baseCase.id}`).set("Authorization", `Bearer ${lawyerBToken}`);
    expectErrorShape(other, 404, "NOT_FOUND");
    expect(prisma.case.findFirst.mock.calls[1][0].where).toEqual({ id: baseCase.id, lawyerId: "lawyer-b" });
  });

  it("returns 400 for a malformed id without querying Prisma", async () => {
    const res = await request(app).get("/api/cases/not-a-uuid").set("Authorization", `Bearer ${lawyerAToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
    expect(prisma.case.findFirst).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/cases/:id", () => {
  it("updates with id and lawyerId and writes only supplied fields", async () => {
    prisma.case.update.mockResolvedValue({ ...baseCase, status: "IN_PROGRESS" });

    const res = await request(app)
      .patch(`/api/cases/${baseCase.id}`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ status: "IN_PROGRESS", lawyerId: "lawyer-evil" });

    expect(res.status).toBe(200);
    expect(res.body.case.status).toBe("IN_PROGRESS");
    expect(prisma.case.update.mock.calls[0][0].where).toEqual({ id: baseCase.id, lawyerId: "lawyer-a" });
    expect(prisma.case.update.mock.calls[0][0].data).toEqual({ status: "IN_PROGRESS" });
  });

  it("returns 400 for an empty update", async () => {
    const res = await request(app).patch(`/api/cases/${baseCase.id}`).set("Authorization", `Bearer ${lawyerAToken}`).send({});
    expectErrorShape(res, 400, "VALIDATION_ERROR");
    expect(prisma.case.update).not.toHaveBeenCalled();
  });

  it("validates ownership before reassigning a case to another client", async () => {
    prisma.client.findFirst.mockResolvedValue({ id: otherClientId });
    prisma.case.update.mockResolvedValue({ ...baseCase, clientId: otherClientId });

    await request(app)
      .patch(`/api/cases/${baseCase.id}`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ clientId: otherClientId });

    expect(prisma.client.findFirst.mock.calls[0][0].where).toEqual({ id: otherClientId, lawyerId: "lawyer-a" });
    expect(prisma.case.update.mock.calls[0][0].data).toEqual({ clientId: otherClientId });
  });

  it("returns 404 without updating when the new client is not owned", async () => {
    prisma.client.findFirst.mockResolvedValue(null);

    const res = await request(app)
      .patch(`/api/cases/${baseCase.id}`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ clientId: otherClientId });

    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.case.update).not.toHaveBeenCalled();
  });

  it("maps P2025 to 404 and P2002 to 409", async () => {
    prisma.case.update.mockRejectedValueOnce(knownError("P2025"));
    const missing = await request(app).patch(`/api/cases/${baseCase.id}`).set("Authorization", `Bearer ${lawyerAToken}`).send({ title: "New" });
    expectErrorShape(missing, 404, "NOT_FOUND");

    prisma.case.update.mockRejectedValueOnce(knownError("P2002"));
    const duplicate = await request(app).patch(`/api/cases/${baseCase.id}`).set("Authorization", `Bearer ${lawyerAToken}`).send({ caseNumber: "DUP-001" });
    expectErrorShape(duplicate, 409, "CASE_NUMBER_IN_USE");
  });
});

describe("DELETE /api/cases/:id", () => {
  it("deletes with id and lawyerId and returns an empty 204", async () => {
    prisma.case.delete.mockResolvedValue({ id: baseCase.id });

    const res = await request(app).delete(`/api/cases/${baseCase.id}`).set("Authorization", `Bearer ${lawyerAToken}`);

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    expect(prisma.case.delete.mock.calls[0][0].where).toEqual({ id: baseCase.id, lawyerId: "lawyer-a" });
  });

  it("returns 404 for another lawyer's record", async () => {
    prisma.case.delete.mockRejectedValue(knownError("P2025"));

    const res = await request(app).delete(`/api/cases/${baseCase.id}`).set("Authorization", `Bearer ${lawyerBToken}`);

    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.case.delete.mock.calls[0][0].where).toEqual({ id: baseCase.id, lawyerId: "lawyer-b" });
  });

  it("returns 409 CASE_HAS_HEARINGS without deleting when hearings exist", async () => {
    prisma.hearing.count.mockResolvedValue(2);

    const res = await request(app)
      .delete(`/api/cases/${baseCase.id}`)
      .set("Authorization", `Bearer ${lawyerAToken}`);

    expectErrorShape(res, 409, "CASE_HAS_HEARINGS");
    expect(prisma.case.delete).not.toHaveBeenCalled();
  });

  it("returns 409 CASE_HAS_DOCUMENTS when document relations restrict deletion", async () => {
    prisma.case.delete.mockRejectedValue(knownError("P2003"));

    const res = await request(app)
      .delete(`/api/cases/${baseCase.id}`)
      .set("Authorization", `Bearer ${lawyerAToken}`);

    expectErrorShape(res, 409, "CASE_HAS_DOCUMENTS");
  });

  it("maps a real PostgreSQL RESTRICT violation (SQLSTATE 23001) to 409", async () => {
    prisma.case.delete.mockRejectedValue(
      new Prisma.PrismaClientUnknownRequestError(
        'ConnectorError(PostgresError { code: "23001", message: "violates RESTRICT setting of foreign key constraint Document_caseId_fkey", severity: "ERROR" })',
        { clientVersion: "6.19.0" }
      )
    );

    const res = await request(app)
      .delete(`/api/cases/${baseCase.id}`)
      .set("Authorization", `Bearer ${lawyerAToken}`);

    expectErrorShape(res, 409, "CASE_HAS_DOCUMENTS");
  });
});

describe("case error handling", () => {
  it("returns 500 without leaking unexpected database text", async () => {
    prisma.case.findFirst.mockRejectedValue(new Error("boom-case-db-text"));

    const res = await request(app).get(`/api/cases/${baseCase.id}`).set("Authorization", `Bearer ${lawyerAToken}`);

    expectErrorShape(res, 500, "INTERNAL_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("boom-case-db-text");
  });
});
