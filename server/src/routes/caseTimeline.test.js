import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    document: { findMany: vi.fn() },
    hearing: { findMany: vi.fn() },
  },
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const otherToken = jwt.sign({ sub: "lawyer-b", role: "LAWYER" }, TEST_SECRET);
const clientToken = jwt.sign({ sub: "client-1", role: "CLIENT" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const url = `/api/cases/${caseId}/timeline`;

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
  prisma.case.findFirst.mockResolvedValue({
    id: caseId,
    title: "Timeline Case",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  });
  prisma.document.findMany.mockResolvedValue([
    {
      id: "doc-1",
      originalName: "contract.txt",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      status: "COMPLETED",
      processedAt: new Date("2026-02-01T01:00:00.000Z"),
      failedAt: null,
      failureCount: 0,
      aiSummary: null,
      structured: {
        extractedFields: [
          { fieldName: "importantDates", value: "2026-03-03", sourceExcerpt: "deadline 2026-03-03", confidence: 90 },
          { fieldName: "parties", value: "Acme", sourceExcerpt: "Acme", confidence: 80 },
        ],
      },
    },
  ]);
  prisma.hearing.findMany.mockResolvedValue([
    {
      id: "hearing-1",
      hearingDate: new Date("2999-01-15T09:00:00.000Z"),
      court: "County Court",
      purpose: "Trial",
      status: "SCHEDULED",
    },
  ]);
});

describe("GET /api/cases/:caseId/timeline", () => {
  it("returns chronological events with origins and targets, without lawyerId", async () => {
    const res = await request(app).get(url).set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    const types = res.body.events.map((e) => e.type);
    expect(types).toEqual(["case_created", "document_uploaded", "extracted_date", "hearing"]);

    const dates = res.body.events.map((e) => new Date(e.date).getTime());
    expect([...dates].sort((a, b) => a - b)).toEqual(dates);

    const hearing = res.body.events.find((e) => e.type === "hearing");
    expect(hearing.origin).toBe("user");
    expect(hearing.upcoming).toBe(true);
    expect(hearing.target).toEqual({ kind: "hearing", hearingId: "hearing-1" });

    const extracted = res.body.events.find((e) => e.type === "extracted_date");
    expect(extracted.origin).toBe("document");
    expect(extracted.note).toBe("Extracted, verify");
    expect(extracted.target).toEqual({ kind: "document", documentId: "doc-1" });

    expect(JSON.stringify(res.body)).not.toContain("lawyerId");
    expect(JSON.stringify(res.body)).not.toContain("lawyer-a");
  });

  it("requires authentication and lawyer role", async () => {
    expectErrorShape(await request(app).get(url), 401, "UNAUTHENTICATED");
    expectErrorShape(
      await request(app).get(url).set("Authorization", `Bearer ${clientToken}`),
      403,
      "FORBIDDEN"
    );
  });

  it("404s for another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app).get(url).set("Authorization", `Bearer ${otherToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.document.findMany).not.toHaveBeenCalled();
  });

  it("validates case id", async () => {
    const res = await request(app)
      .get("/api/cases/not-a-uuid/timeline")
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
  });

  it("returns only the case-created event for an empty case", async () => {
    prisma.document.findMany.mockResolvedValue([]);
    prisma.hearing.findMany.mockResolvedValue([]);

    const res = await request(app).get(url).set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.events).toHaveLength(1);
    expect(res.body.events[0].type).toBe("case_created");
  });
});
