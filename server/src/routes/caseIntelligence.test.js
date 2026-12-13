import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    document: { findMany: vi.fn() },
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

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

const baseDocument = {
  id: "22222222-2222-4222-8222-222222222222",
  status: "COMPLETED",
  originalName: "agreement.pdf",
  aiSummary: null,
  structured: null,
  error: null,
  processedAt: new Date("2026-12-12T10:00:00.000Z"),
  failedAt: null,
  failureCount: 0,
};

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: id === "client-1" ? "CLIENT" : "LAWYER" })
  );
  prisma.case.findFirst.mockResolvedValue({
    id: caseId,
    title: "Acme v Doe",
    status: "OPEN",
    clientId: "client-1",
  });
});

describe("GET /api/cases/:caseId/intelligence", () => {
  it("requires authentication and a lawyer role", async () => {
    expectErrorShape(
      await request(app).get(`/api/cases/${caseId}/intelligence`),
      401,
      "UNAUTHENTICATED"
    );
    expectErrorShape(
      await request(app)
        .get(`/api/cases/${caseId}/intelligence`)
        .set("Authorization", `Bearer ${clientToken}`),
      403,
      "FORBIDDEN"
    );
  });

  it("rejects malformed case ids", async () => {
    const res = await request(app)
      .get("/api/cases/not-a-uuid/intelligence")
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
  });

  it("returns 404 for another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .get(`/api/cases/${caseId}/intelligence`)
      .set("Authorization", `Bearer ${otherLawyerToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });

  it("handles a case with no documents", async () => {
    prisma.document.findMany.mockResolvedValue([]);
    const res = await request(app)
      .get(`/api/cases/${caseId}/intelligence`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.totalDocuments).toBe(0);
    expect(res.body.importantDates).toEqual([]);
    expect(res.body.keyFacts).toEqual([]);
    expect(res.body.timeline).toEqual([]);
    expect(res.body.conflictFlags).toEqual([]);
  });

  it("aggregates document facts and AI interpretations with source links", async () => {
    prisma.document.findMany.mockResolvedValue([
      {
        ...baseDocument,
        structured: {
          extractionMethod: "heuristic",
          extractedFields: [
            {
              fieldName: "importantDates",
              value: "2026-04-15",
              confidence: 85,
              sourceExcerpt: "due by 2026-04-15",
            },
            {
              fieldName: "caseNumbers",
              value: "ACME-2026-001",
              confidence: 80,
              sourceExcerpt: "Case No. ACME-2026-001",
            },
          ],
        },
        aiSummary: {
          shortSummary: "A services agreement.",
          importantFacts: ["Payment is due on 2026-04-15."],
          importantDates: ["2026-04-15"],
        },
      },
      {
        ...baseDocument,
        id: "33333333-3333-4333-8333-333333333333",
        originalName: "invoice.pdf",
        structured: {
          extractionMethod: "heuristic",
          extractedFields: [
            {
              fieldName: "importantDates",
              value: "2026-04-15",
              confidence: 85,
              sourceExcerpt: "invoice date 2026-04-15",
            },
          ],
        },
        aiSummary: { importantFacts: ["Invoice total is unpaid."], importantDates: [] },
      },
    ]);

    const res = await request(app)
      .get(`/api/cases/${caseId}/intelligence`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.totalDocuments).toBe(2);
    expect(res.body.processedDocuments).toBe(2);

    const factOrigins = res.body.keyFacts.map((fact) => fact.origin);
    expect(factOrigins).toContain("document");
    expect(factOrigins).toContain("ai");
    for (const fact of res.body.keyFacts) {
      expect(fact.documentId).toBeTruthy();
      expect(fact.documentName).toBeTruthy();
    }

    for (const date of res.body.importantDates) {
      expect(date.documentId).toBeTruthy();
      expect(["document", "ai"]).toContain(date.origin);
    }

    const conflict = res.body.conflictFlags.find(
      (flag) => flag.type === "DATE_IN_MULTIPLE_DOCUMENTS"
    );
    expect(conflict).toBeTruthy();
    expect(conflict.documentIds).toHaveLength(2);
    expect(conflict.needsReview).toBe(true);

    expect(res.body.timeline).toHaveLength(2);
    expect(res.body.timeline[0].documentId).toBeTruthy();
  });

  it("reports failed and pending document statuses", async () => {
    prisma.document.findMany.mockResolvedValue([
      {
        ...baseDocument,
        status: "FAILED",
        error: { code: "NO_TEXT_FOUND", message: "OCR is required." },
        failureCount: 1,
        failedAt: new Date("2026-12-12T11:00:00.000Z"),
      },
      { ...baseDocument, id: "44444444-4444-4444-8444-444444444444", status: "PENDING" },
    ]);

    const res = await request(app)
      .get(`/api/cases/${caseId}/intelligence`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.failedDocuments).toBe(1);
    expect(res.body.pendingDocuments).toBe(1);
    const failed = res.body.documents.find((doc) => doc.status === "FAILED");
    expect(failed.error.code).toBe("NO_TEXT_FOUND");
  });
});
