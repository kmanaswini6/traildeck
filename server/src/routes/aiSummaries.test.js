import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
  },
}));

vi.mock("../ai/summaries.js", () => ({
  startSummaryProcessing: vi.fn(),
  getSummary: vi.fn(),
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";
import { getSummary, startSummaryProcessing } from "../ai/summaries.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const clientToken = jwt.sign({ sub: "client-1", role: "CLIENT" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const documentId = "22222222-2222-4222-8222-222222222222";
const working = `/api/cases/${caseId}/documents/${documentId}/summaries`;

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

describe("AI summary routes", () => {
  it("requires authentication and lawyer role", async () => {
    expectErrorShape(
      await request(app).post(working),
      401,
      "UNAUTHENTICATED"
    );
    expectErrorShape(
      await request(app).post(working).set("Authorization", `Bearer ${clientToken}`),
      403,
      "FORBIDDEN"
    );
  });

  it("returns a generated summary", async () => {
    startSummaryProcessing.mockResolvedValue({
      success: true,
      data: { shortSummary: "Summary." },
    });

    const res = await request(app)
      .post(working)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.summary.shortSummary).toBe("Summary.");
    expect(startSummaryProcessing).toHaveBeenCalledWith(documentId, "lawyer-a", caseId);
  });

  it("maps NOT_CONFIGURED to 503", async () => {
    startSummaryProcessing.mockResolvedValue({
      success: false,
      error: "NOT_CONFIGURED",
      message: "No key.",
    });

    const res = await request(app)
      .post(working)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 503, "NOT_CONFIGURED");
  });

  it("maps MALFORMED_RESPONSE to 502", async () => {
    startSummaryProcessing.mockResolvedValue({
      success: false,
      error: "MALFORMED_RESPONSE",
      message: "Bad JSON.",
    });

    const res = await request(app)
      .post(working)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 502, "MALFORMED_RESPONSE");
  });

  it("returns a stored summary", async () => {
    getSummary.mockResolvedValue({
      success: true,
      data: { shortSummary: "Stored." },
      status: "COMPLETED",
      processedAt: new Date("2026-12-12T00:00:00.000Z"),
    });

    const res = await request(app)
      .get(working)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.summary.shortSummary).toBe("Stored.");
    expect(getSummary).toHaveBeenCalledWith(documentId, "lawyer-a", caseId);
  });

  it("maps a missing summary to 409", async () => {
    getSummary.mockResolvedValue({
      success: false,
      error: "NOT_PROCESSED",
      message: "No summary.",
    });

    const res = await request(app)
      .get(working)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 409, "NOT_PROCESSED");
  });

  it("maps a cross-lawyer document to 404", async () => {
    getSummary.mockResolvedValue({
      success: false,
      error: "NOT_FOUND",
      message: "Document not found.",
    });

    const res = await request(app)
      .get(working)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });
});
