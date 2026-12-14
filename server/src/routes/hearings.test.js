import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    hearing: { create: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
  },
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const otherLawyerToken = jwt.sign({ sub: "lawyer-b", role: "LAWYER" }, TEST_SECRET);
const clientToken = jwt.sign({ sub: "client-1", role: "CLIENT" }, TEST_SECRET);

const caseId = "11111111-1111-4111-8111-111111111111";
const otherCaseId = "22222222-2222-4222-8222-222222222222";
const hearingId = "33333333-3333-4333-8333-333333333333";
const baseHearing = {
  id: hearingId,
  caseId,
  lawyerId: "lawyer-a",
  hearingDate: new Date("2027-01-15T09:00:00.000Z"),
  court: "County Court",
  purpose: "Status conference",
  status: "SCHEDULED",
  notes: "Bring the file.",
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
  updatedAt: new Date("2026-12-01T00:00:00.000Z"),
};
const baseUrl = `/api/cases/${caseId}/hearings`;

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(typeof res.body.error.message).toBe("string");
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: id === "client-1" ? "CLIENT" : "LAWYER" })
  );
  prisma.case.findFirst.mockResolvedValue({ id: caseId });
  prisma.hearing.create.mockResolvedValue(baseHearing);
  prisma.hearing.findMany.mockResolvedValue([baseHearing]);
  prisma.hearing.findFirst.mockResolvedValue({ id: hearingId });
  prisma.hearing.update.mockResolvedValue({ ...baseHearing, status: "ADJOURNED" });
  prisma.hearing.delete.mockResolvedValue(baseHearing);
});

describe("POST /api/cases/:caseId/hearings", () => {
  it("creates a hearing for the token lawyer, ignoring any body lawyerId", async () => {
    const res = await request(app)
      .post(baseUrl)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({
        hearingDate: "2027-01-15T09:00:00Z",
        court: "County Court",
        purpose: "Status conference",
        notes: "Bring the file.",
        lawyerId: "lawyer-evil",
      });

    expect(res.status).toBe(201);
    expect(res.body.hearing).toMatchObject({ caseId, lawyerId: "lawyer-a", status: "SCHEDULED" });
    const data = prisma.hearing.create.mock.calls[0][0].data;
    expect(data.lawyerId).toBe("lawyer-a");
    expect(data.caseId).toBe(caseId);
    expect(data.hearingDate).toBeInstanceOf(Date);
  });

  it("allows past hearing dates and date-only ISO values", async () => {
    const res = await request(app)
      .post(baseUrl)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ hearingDate: "2020-05-01" });

    expect(res.status).toBe(201);
    expect(prisma.hearing.create.mock.calls[0][0].data.hearingDate.toISOString()).toBe(
      "2020-05-01T00:00:00.000Z"
    );
  });

  it("requires authentication and lawyer role", async () => {
    expectErrorShape(await request(app).post(baseUrl).send({ hearingDate: "2027-01-15" }), 401, "UNAUTHENTICATED");
    expectErrorShape(
      await request(app).post(baseUrl).set("Authorization", `Bearer ${clientToken}`).send({ hearingDate: "2027-01-15" }),
      403,
      "FORBIDDEN"
    );
  });

  it("404s for another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .post(baseUrl)
      .set("Authorization", `Bearer ${otherLawyerToken}`)
      .send({ hearingDate: "2027-01-15" });
    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.hearing.create).not.toHaveBeenCalled();
  });

  it("validates dates, lengths, and status", async () => {
    const bad = [
      { hearingDate: "next friday" },
      { hearingDate: "2027-13-40" },
      { hearingDate: "2027-01-15", purpose: "x".repeat(201) },
      { hearingDate: "2027-01-15", court: "x".repeat(201) },
      { hearingDate: "2027-01-15", notes: "x".repeat(2001) },
      { hearingDate: "2027-01-15", status: "MAYBE" },
      {},
    ];
    for (const body of bad) {
      const res = await request(app)
        .post(baseUrl)
        .set("Authorization", `Bearer ${lawyerToken}`)
        .send(body);
      expectErrorShape(res, 400, "VALIDATION_ERROR");
    }
    expect(prisma.hearing.create).not.toHaveBeenCalled();
  });
});

describe("GET /api/cases/:caseId/hearings", () => {
  it("lists scoped by case+lawyer sorted by date ascending", async () => {
    const res = await request(app).get(baseUrl).set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const arg = prisma.hearing.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ caseId, lawyerId: "lawyer-a" });
    expect(arg.orderBy).toEqual({ hearingDate: "asc" });
  });

  it("supports status and when filters", async () => {
    await request(app)
      .get(`${baseUrl}?status=ADJOURNED&when=upcoming`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    const where = prisma.hearing.findMany.mock.calls[0][0].where;
    expect(where.status).toBe("ADJOURNED");
    expect(where.hearingDate.gte).toBeInstanceOf(Date);

    await request(app).get(`${baseUrl}?when=past`).set("Authorization", `Bearer ${lawyerToken}`);
    const pastWhere = prisma.hearing.findMany.mock.calls[1][0].where;
    expect(pastWhere.hearingDate.lt).toBeInstanceOf(Date);
  });

  it("rejects invalid status/when values", async () => {
    expectErrorShape(
      await request(app).get(`${baseUrl}?status=MAYBE`).set("Authorization", `Bearer ${lawyerToken}`),
      400,
      "VALIDATION_ERROR"
    );
    expectErrorShape(
      await request(app).get(`${baseUrl}?when=soon`).set("Authorization", `Bearer ${lawyerToken}`),
      400,
      "VALIDATION_ERROR"
    );
  });

  it("404s for another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app).get(baseUrl).set("Authorization", `Bearer ${otherLawyerToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.hearing.findMany).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/cases/:caseId/hearings/:hearingId", () => {
  it("updates a scoped hearing", async () => {
    const res = await request(app)
      .patch(`${baseUrl}/${hearingId}`)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ status: "ADJOURNED" });

    expect(res.status).toBe(200);
    expect(res.body.hearing.status).toBe("ADJOURNED");
    expect(prisma.hearing.findFirst.mock.calls[0][0].where).toEqual({
      id: hearingId,
      caseId,
      lawyerId: "lawyer-a",
    });
  });

  it("404s when the hearing belongs to another case", async () => {
    prisma.hearing.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .patch(`${baseUrl}/${hearingId}`)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ status: "COMPLETED" });
    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.hearing.update).not.toHaveBeenCalled();
  });

  it("rejects empty and invalid patches", async () => {
    expectErrorShape(
      await request(app).patch(`${baseUrl}/${hearingId}`).set("Authorization", `Bearer ${lawyerToken}`).send({}),
      400,
      "VALIDATION_ERROR"
    );
    expectErrorShape(
      await request(app)
        .patch(`${baseUrl}/${hearingId}`)
        .set("Authorization", `Bearer ${lawyerToken}`)
        .send({ purpose: "x".repeat(201) }),
      400,
      "VALIDATION_ERROR"
    );
  });

  it("rejects malformed hearing ids", async () => {
    const res = await request(app)
      .patch(`${baseUrl}/not-a-uuid`)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ status: "COMPLETED" });
    expectErrorShape(res, 400, "VALIDATION_ERROR");
  });
});

describe("DELETE /api/cases/:caseId/hearings/:hearingId", () => {
  it("deletes a scoped hearing and returns 204", async () => {
    const res = await request(app)
      .delete(`${baseUrl}/${hearingId}`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expect(res.status).toBe(204);
    expect(prisma.hearing.delete).toHaveBeenCalledWith({ where: { id: hearingId } });
  });

  it("404s for another lawyer's hearing", async () => {
    prisma.hearing.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .delete(`${baseUrl}/${hearingId}`)
      .set("Authorization", `Bearer ${otherLawyerToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.hearing.delete).not.toHaveBeenCalled();
  });
});

describe("hearing error handling", () => {
  it("returns 500 without leaking unexpected database text", async () => {
    prisma.case.findFirst.mockRejectedValue(new Error("boom-hearing-db-text"));
    const res = await request(app).get(baseUrl).set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 500, "INTERNAL_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("boom-hearing-db-text");
  });
});
