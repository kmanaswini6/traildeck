import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    document: { findMany: vi.fn() },
    missingDocumentDismissal: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  },
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const otherToken = jwt.sign({ sub: "lawyer-b", role: "LAWYER" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const url = `/api/cases/${caseId}/missing-documents`;

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: "LAWYER" })
  );
  prisma.case.findFirst.mockResolvedValue({ id: caseId, title: "Case A", type: "Civil" });
  prisma.document.findMany.mockResolvedValue([
    { id: "d1", originalName: "contract.pdf", mimeType: "application/pdf", structured: null },
  ]);
  prisma.missingDocumentDismissal.findMany.mockResolvedValue([]);
  prisma.missingDocumentDismissal.upsert.mockResolvedValue({});
  prisma.missingDocumentDismissal.deleteMany.mockResolvedValue({ count: 1 });
});

describe("GET /api/cases/:caseId/missing-documents", () => {
  it("returns expected vs present vs missing with the exact cautious label", async () => {
    const res = await request(app).get(url).set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.label).toBe("Potentially missing document based on configured expectations.");
    const agreement = res.body.expected.find((e) => e.category === "agreement");
    expect(agreement.present).toBe(true);
    expect(agreement.documentNames).toEqual(["contract.pdf"]);
    expect(res.body.missing.map((m) => m.category)).toEqual(["court_filing"]);
  });

  it("404s for another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app).get(url).set("Authorization", `Bearer ${otherToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });
});

describe("dismiss / undismiss", () => {
  it("dismisses a category idempotently with token lawyer scoping", async () => {
    const res = await request(app)
      .post(`${url}/court_filing/dismiss`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ category: "court_filing", dismissed: true });
    const arg = prisma.missingDocumentDismissal.upsert.mock.calls[0][0];
    expect(arg.create).toMatchObject({ caseId, lawyerId: "lawyer-a", category: "court_filing" });
  });

  it("rejects unknown categories", async () => {
    const res = await request(app)
      .post(`${url}/bogus_category/dismiss`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
    expect(prisma.missingDocumentDismissal.upsert).not.toHaveBeenCalled();
  });

  it("undismisses with scoped delete and 204", async () => {
    const res = await request(app)
      .delete(`${url}/court_filing/dismiss`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(204);
    expect(prisma.missingDocumentDismissal.deleteMany.mock.calls[0][0].where).toEqual({
      caseId,
      lawyerId: "lawyer-a",
      category: "court_filing",
    });
  });

  it("404s dismiss for another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .post(`${url}/court_filing/dismiss`)
      .set("Authorization", `Bearer ${otherToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.missingDocumentDismissal.upsert).not.toHaveBeenCalled();
  });
});
