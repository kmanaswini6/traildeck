import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const clientToken = jwt.sign({ sub: "client-1", role: "CLIENT" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";

const row = {
  id: "22222222-2222-4222-8222-222222222222",
  originalName: "agreement.pdf",
  mimeType: "application/pdf",
  size: 1024,
  status: "COMPLETED",
  caseId,
  caseTitle: "Acme v Doe",
  caseNumber: "DEMO-001",
  createdAt: new Date("2026-12-12T00:00:00.000Z"),
  matchField: "text",
  excerpt: "the agreement shall terminate on 2026-04-15",
};

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: id === "client-1" ? "CLIENT" : "LAWYER" })
  );
  prisma.case.findFirst.mockResolvedValue({ id: caseId });
  prisma.$queryRaw.mockReset();
});

describe("GET /api/documents/search", () => {
  it("requires authentication", async () => {
    const res = await request(app).get("/api/documents/search?q=agreement");
    expectErrorShape(res, 401, "UNAUTHENTICATED");
  });

  it("denies client accounts", async () => {
    const res = await request(app)
      .get("/api/documents/search?q=agreement")
      .set("Authorization", `Bearer ${clientToken}`);
    expectErrorShape(res, 403, "FORBIDDEN");
  });

  it("returns paginated results with excerpts and case metadata", async () => {
    prisma.$queryRaw
      .mockResolvedValueOnce([{ count: 1n }])
      .mockResolvedValueOnce([row]);

    const res = await request(app)
      .get("/api/documents/search?q=terminate&page=1&pageSize=20")
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.page).toBe(1);
    expect(res.body.pageSize).toBe(20);
    expect(res.body.totalPages).toBe(1);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      originalName: "agreement.pdf",
      caseTitle: "Acme v Doe",
      matchField: "text",
    });
    expect(res.body.data[0].excerpt).toMatch(/terminate/);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it("supports browsing with filters and no query text", async () => {
    prisma.$queryRaw
      .mockResolvedValueOnce([{ count: 1n }])
      .mockResolvedValueOnce([row]);

    const res = await request(app)
      .get("/api/documents/search?status=COMPLETED&type=pdf&caseId=" + caseId)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.query).toBe("");
    expect(res.body.filters).toMatchObject({
      caseId,
      status: "COMPLETED",
      type: "pdf",
    });
    expect(prisma.case.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: caseId, lawyerId: "lawyer-a" },
      })
    );
  });

  it("returns 404 for a case owned by another lawyer", async () => {
    prisma.case.findFirst.mockResolvedValue(null);

    const res = await request(app)
      .get(`/api/documents/search?caseId=${caseId}`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("rejects invalid status filters", async () => {
    const res = await request(app)
      .get("/api/documents/search?status=DELETED")
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
  });

  it("rejects oversized pages and queries", async () => {
    const pageRes = await request(app)
      .get("/api/documents/search?pageSize=51")
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(pageRes, 400, "VALIDATION_ERROR");

    const queryRes = await request(app)
      .get(`/api/documents/search?q=${"x".repeat(201)}`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(queryRes, 400, "VALIDATION_ERROR");
  });

  it("rejects non-numeric pagination", async () => {
    const res = await request(app)
      .get("/api/documents/search?page=abc")
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
  });
});
