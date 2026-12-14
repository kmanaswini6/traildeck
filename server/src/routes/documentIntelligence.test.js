import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    document: { findFirst: vi.fn() },
  },
}));

vi.mock("../documentProcessor.js", () => ({
  processDocument: vi.fn(),
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";
import { processDocument } from "../documentProcessor.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const otherLawyerToken = jwt.sign({ sub: "lawyer-b", role: "LAWYER" }, TEST_SECRET);
const clientToken = jwt.sign({ sub: "client-1", role: "CLIENT" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const documentId = "22222222-2222-4222-8222-222222222222";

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
});

describe("document intelligence endpoints", () => {
  it("requires authentication and lawyer role", async () => {
    expectErrorShape(
      await request(app).get(
        `/api/cases/${caseId}/documents/${documentId}/intelligence`
      ),
      401,
      "UNAUTHENTICATED"
    );
    expectErrorShape(
      await request(app)
        .get(`/api/cases/${caseId}/documents/${documentId}/intelligence`)
        .set("Authorization", `Bearer ${clientToken}`),
      403,
      "FORBIDDEN"
    );
  });

  it("rejects malformed ids", async () => {
    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/not-a-uuid/intelligence`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
  });

  it("returns document intelligence with explicit origins", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      status: "COMPLETED",
      extractedText: "Agreement text",
      aiSummary: { shortSummary: "AI interpretation." },
      structured: { extractionMethod: "heuristic", extractedFields: [] },
      error: null,
      processedAt: new Date("2026-12-12T10:00:00.000Z"),
      failedAt: null,
      failureCount: 0,
      originalName: "agreement.pdf",
      caseId,
    });

    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/intelligence`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.extractedText).toBe("Agreement text");
    expect(res.body.aiSummaryOrigin).toBe("ai");
    expect(res.body.structuredOrigin).toBe("document");
    expect(prisma.document.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: documentId, caseId } })
    );
  });

  it("hides documents that do not belong to the case", async () => {
    prisma.document.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/intelligence`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });

  it("returns 404 for a case owned by another lawyer", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/intelligence`)
      .set("Authorization", `Bearer ${otherLawyerToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });

  it("refuses to retry a completed document", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      status: "COMPLETED",
      error: null,
      failureCount: 0,
    });
    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/${documentId}/intelligence/retry`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 409, "INVALID_STATE");
    expect(processDocument).not.toHaveBeenCalled();
  });

  it("forwards a PROCESSING document to the processor for stale recovery", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      status: "PROCESSING",
      error: null,
      failureCount: 0,
    });
    processDocument.mockResolvedValue({
      ok: true,
      status: "COMPLETED",
      message: "TXT text extracted successfully.",
    });

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/${documentId}/intelligence/retry`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(processDocument).toHaveBeenCalledWith(documentId, caseId);
  });

  it("maps a still-active PROCESSING document to 409 ALREADY_PROCESSING", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      status: "PROCESSING",
      error: null,
      failureCount: 0,
    });
    processDocument.mockResolvedValue({
      ok: false,
      code: "ALREADY_PROCESSING",
      message: "This document is already being processed.",
    });

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/${documentId}/intelligence/retry`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 409, "ALREADY_PROCESSING");
  });

  it("retries a failed document through the shared processor", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      status: "FAILED",
      error: { code: "EXTRACTION_FAILED" },
      failureCount: 1,
    });
    processDocument.mockResolvedValue({
      ok: true,
      status: "COMPLETED",
      message: "TXT text extracted successfully.",
    });

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/${documentId}/intelligence/retry`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("COMPLETED");
    expect(processDocument).toHaveBeenCalledWith(documentId, caseId);
  });
});
