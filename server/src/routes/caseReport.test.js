import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    document: { findMany: vi.fn() },
    hearing: { findMany: vi.fn() },
    missingDocumentDismissal: { findMany: vi.fn() },
    chatMessage: { findMany: vi.fn() },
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
const url = `/api/cases/${caseId}/report`;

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
  prisma.case.findFirst.mockResolvedValue({
    id: caseId,
    title: "Report Case",
    caseNumber: "R-001",
    court: "County Court",
    type: "Civil",
    opposingParty: "Acme",
    status: "OPEN",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-02-01T00:00:00.000Z"),
    lawyerId: "lawyer-a",
    client: { id: "client-1", name: "Ava Client", email: "ava@example.com", phone: "555" },
  });
  prisma.document.findMany.mockResolvedValue([
    {
      id: "doc-1",
      originalName: "contract.txt",
      mimeType: "text/plain",
      size: 120,
      status: "COMPLETED",
      indexStatus: "INDEXED",
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
      processedAt: new Date("2026-01-02T01:00:00.000Z"),
      failedAt: null,
      error: { code: "SECRET_RAW", message: "raw provider failure text" },
      aiSummary: {
        shortSummary: "A contract.",
        detailedSummary: "Detailed contract summary.",
        importantFacts: ["Signed in January."],
        importantDates: ["2026-03-03"],
      },
      structured: {
        extractedFields: [
          { fieldName: "documentType", value: "Contract", confidence: 80, sourceExcerpt: "contract" },
          { fieldName: "importantDates", value: "2026-03-03", confidence: 90, sourceExcerpt: "deadline 2026-03-03" },
        ],
      },
    },
  ]);
  prisma.hearing.findMany.mockResolvedValue([
    {
      id: "h1",
      hearingDate: new Date("2999-01-15T09:00:00.000Z"),
      court: "County Court",
      purpose: "Trial",
      status: "SCHEDULED",
      notes: "Bring exhibits.",
      lawyerId: "lawyer-a",
    },
  ]);
  prisma.missingDocumentDismissal.findMany.mockResolvedValue([]);
  prisma.chatMessage.findMany.mockResolvedValue([
    { id: "m2", role: "ASSISTANT", content: "Thirty days.", createdAt: new Date("2026-02-02T00:00:00.000Z") },
    { id: "m1", role: "USER", content: "When is the deadline?", createdAt: new Date("2026-02-01T00:00:00.000Z") },
  ]);
});

describe("GET /api/cases/:caseId/report", () => {
  it("assembles all sections from persisted data without leaking lawyerId or raw errors", async () => {
    const res = await request(app).get(url).set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.case).toMatchObject({ title: "Report Case", caseNumber: "R-001", status: "OPEN" });
    expect(res.body.client).toMatchObject({ name: "Ava Client" });
    expect(res.body.documents[0].summary.shortSummary).toBe("A contract.");
    expect(res.body.documents[0].indexStatus).toBe("INDEXED");
    expect(res.body.documents[0].errorCode).toBe("SECRET_RAW");
    expect(res.body.hearings[0]).toMatchObject({ purpose: "Trial", upcoming: true });
    expect(res.body.timeline.map((e) => e.type)).toContain("extracted_date");
    expect(res.body.missingDocuments.missing.map((m) => m.category)).toEqual(["court_filing"]);
    expect(res.body.aiActivity.map((m) => m.role)).toEqual(["USER", "ASSISTANT"]);
    expect(res.body.counts).toMatchObject({ documents: 1, indexedDocuments: 1, hearings: 1 });

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("lawyerId");
    expect(serialized).not.toContain("lawyer-a");
    expect(serialized).not.toContain("raw provider failure text");
  });

  it("404s for another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app).get(url).set("Authorization", `Bearer ${otherToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });

  it("requires authentication", async () => {
    expectErrorShape(await request(app).get(url), 401, "UNAUTHENTICATED");
  });
});
