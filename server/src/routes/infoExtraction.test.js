import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    document: { findFirst: vi.fn(), update: vi.fn() },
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
  prisma.document.update.mockResolvedValue({});
});

describe("structured extraction route", () => {
  it("requires authentication and lawyer role", async () => {
    expectErrorShape(
      await request(app).get(
        `/api/cases/${caseId}/documents/${documentId}/structured-extraction`
      ),
      401,
      "UNAUTHENTICATED"
    );
    expectErrorShape(
      await request(app)
        .get(`/api/cases/${caseId}/documents/${documentId}/structured-extraction`)
        .set("Authorization", `Bearer ${clientToken}`),
      403,
      "FORBIDDEN"
    );
  });

  it("returns grounded structured fields and persists them", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      status: "COMPLETED",
      extractedText:
        "LEGAL SERVICES AGREEMENT dated 2026-03-03 between Plaintiff: Jane Doe and Defendant: Acme. The total amount of $12,500.00 is due by 2026-04-15.",
    });

    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/structured-extraction`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.extraction.extractionMethod).toBe("heuristic");
    expect(res.body.extraction.extractedFields.length).toBeGreaterThan(0);
    expect(prisma.document.update).toHaveBeenCalledWith({
      where: { id: documentId },
      data: { structured: expect.objectContaining({ extractionMethod: "heuristic" }) },
    });
  });

  it("returns 422 when the document has no extracted text", async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: documentId,
      caseId,
      originalName: "agreement.txt",
      status: "PENDING",
      extractedText: null,
    });

    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/structured-extraction`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 422, "NO_EXTRACTED_TEXT");
  });

  it("returns 404 for a document outside the case", async () => {
    prisma.document.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/structured-extraction`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });
});
