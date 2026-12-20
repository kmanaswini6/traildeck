import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { count: vi.fn(), findMany: vi.fn() },
    client: { count: vi.fn() },
    document: { count: vi.fn(), findMany: vi.fn() },
    hearing: { findMany: vi.fn() },
    chatMessage: { findMany: vi.fn() },
    missingDocumentDismissal: { findMany: vi.fn() },
    task: { findMany: vi.fn() },
    documentRequest: { findMany: vi.fn() },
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
  prisma.case.count
    .mockResolvedValueOnce(5) // total
    .mockResolvedValueOnce(2); // closed
  prisma.client.count.mockResolvedValue(3);
  prisma.document.count.mockResolvedValueOnce(7).mockResolvedValueOnce(1);
  prisma.hearing.findMany.mockResolvedValue([
    {
      id: "h1",
      hearingDate: new Date("2999-01-15T09:00:00.000Z"),
      purpose: "Trial",
      court: "County",
      status: "SCHEDULED",
      case: { id: caseId, title: "Case A", caseNumber: "A-1" },
    },
  ]);
  prisma.case.findMany
    .mockResolvedValueOnce([
      { id: caseId, title: "Case A", caseNumber: "A-1", status: "OPEN", type: "Civil", updatedAt: new Date(), client: { id: "c1", name: "Ava" } },
    ])
    .mockResolvedValueOnce([{ id: caseId, title: "Case A", caseNumber: "A-1", type: "Civil" }]);
  prisma.document.findMany.mockResolvedValue([
    {
      id: "d1",
      originalName: "contract.pdf",
      status: "COMPLETED",
      createdAt: new Date(),
      caseId,
      case: { title: "Case A", caseNumber: "A-1" },
    },
  ]);
  prisma.chatMessage.findMany.mockResolvedValue([
    {
      id: "m1",
      content: "The deadline is thirty days.",
      createdAt: new Date(),
      caseId,
      case: { title: "Case A", caseNumber: "A-1" },
    },
  ]);
  prisma.missingDocumentDismissal.findMany.mockResolvedValue([]);
  prisma.task.findMany.mockResolvedValue([
    {
      id: "t1", title: "File appearance", dueAt: new Date("2999-01-16T10:00:00.000Z"),
      priority: "HIGH", status: "PENDING", updatedAt: new Date(),
      caseId, case: { title: "Case A", caseNumber: "A-1" },
    },
  ]);
  prisma.documentRequest.findMany.mockResolvedValue([
    {
      id: "r1", title: "ID proof", dueDate: new Date("2999-01-17T00:00:00.000Z"),
      status: "REQUESTED", caseId, case: { title: "Case A", caseNumber: "A-1" },
    },
  ]);
});

describe("GET /api/dashboard", () => {
  it("returns lawyer-scoped counts, upcoming hearings, recents, AI activity, and missing summaries", async () => {
    const res = await request(app).get("/api/dashboard").set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({
      cases: 5,
      activeCases: 3,
      completedCases: 2,
      clients: 3,
      documents: 7,
      failedDocuments: 1,
    });
    expect(res.body.upcomingHearings[0]).toMatchObject({ caseTitle: "Case A", purpose: "Trial" });
    expect(res.body.calendarEvents.map((e) => e.kind)).toEqual(
      expect.arrayContaining(["HEARING", "TASK", "DOCUMENT_REQUEST"])
    );
    expect(res.body.calendarEvents.find((e) => e.kind === "TASK")).toMatchObject({ title: "File appearance", caseTitle: "Case A" });
    expect(prisma.documentRequest.findMany.mock.calls[0][0].where).toMatchObject({ lawyerId: "lawyer-a" });
    expect(res.body.recentCases).toHaveLength(1);
    expect(res.body.recentDocuments[0].originalName).toBe("contract.pdf");
    expect(res.body.recentAiActivity[0].snippet).toContain("thirty days");

    // Contract document classified via documents-batch query below covers
    // agreement as present in the missing computation only when structured
    // or filename matches: filename "contract.pdf" matches agreement.
    expect(res.body.potentiallyMissing).toHaveLength(1);
    expect(res.body.potentiallyMissing[0]).toMatchObject({ caseId });
    expect(res.body.potentiallyMissing[0].missing.map((m) => m.category)).toEqual(["court_filing"]);

    // Scoping assertions: every query carries the token lawyer.
    expect(prisma.case.count.mock.calls[0][0].where.lawyerId).toBe("lawyer-a");
    expect(prisma.hearing.findMany.mock.calls[0][0].where.lawyerId).toBe("lawyer-a");
    expect(prisma.hearing.findMany.mock.calls[0][0].where.hearingDate.gte).toBeInstanceOf(Date);
    expect(JSON.stringify(res.body)).not.toContain("lawyer-a");
  });

  it("requires authentication and lawyer role", async () => {
    expectErrorShape(await request(app).get("/api/dashboard"), 401, "UNAUTHENTICATED");
    expectErrorShape(
      await request(app).get("/api/dashboard").set("Authorization", `Bearer ${clientToken}`),
      403,
      "FORBIDDEN"
    );
  });

  it("returns 500 without leaking database text on failure", async () => {
    prisma.case.count.mockReset();
    prisma.case.count.mockRejectedValue(new Error("boom-dashboard-db-text"));
    const res = await request(app).get("/api/dashboard").set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 500, "INTERNAL_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("boom-dashboard-db-text");
  });
});
