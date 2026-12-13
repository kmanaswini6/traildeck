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

describe("document processing routes", () => {
  it("requires authentication and lawyer role", async () => {
    expectErrorShape(
      await request(app).post(`/api/cases/${caseId}/documents/${documentId}/process`),
      401,
      "UNAUTHENTICATED"
    );
    expectErrorShape(
      await request(app)
        .post(`/api/cases/${caseId}/documents/${documentId}/process`)
        .set("Authorization", `Bearer ${clientToken}`),
      403,
      "FORBIDDEN"
    );
  });

  it("rejects malformed document ids", async () => {
    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/not-a-uuid/process`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
  });

  it("runs extraction and returns the completed status", async () => {
    processDocument.mockResolvedValue({
      ok: true,
      status: "COMPLETED",
      message: "TXT text extracted successfully.",
      document: { id: documentId, status: "COMPLETED", processedAt: new Date() },
    });

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/${documentId}/process`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("COMPLETED");
    expect(processDocument).toHaveBeenCalledWith(documentId, caseId);
  });

  it("returns 409 for an in-flight document", async () => {
    processDocument.mockResolvedValue({
      ok: false,
      code: "ALREADY_PROCESSING",
      message: "Already processing.",
    });

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/${documentId}/process`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 409, "ALREADY_PROCESSING");
  });

  it("returns a persisted extraction failure with its reason", async () => {
    processDocument.mockResolvedValue({
      ok: false,
      status: "FAILED",
      code: "NO_TEXT_FOUND",
      message: "OCR is required.",
    });

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/${documentId}/process`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("FAILED");
    expect(res.body.error.code).toBe("NO_TEXT_FOUND");
    expect(res.body.error.message).toMatch(/OCR/i);
  });

  it("returns extraction status only for the requested case", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      status: "COMPLETED",
      extractedText: "text",
      failureCount: 0,
    });

    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/extraction-status`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.document.status).toBe("COMPLETED");
    expect(prisma.document.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: documentId, caseId } })
    );
  });

  it("returns 404 when the document is not in the case", async () => {
    prisma.document.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/extraction-status`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });
});
