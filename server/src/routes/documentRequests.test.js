import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    documentRequest: { create: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    documentRequestSubmission: { update: vi.fn() },
    document: { create: vi.fn() },
    $transaction: vi.fn(),
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("../storage.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    copyStorageObject: vi.fn().mockResolvedValue(undefined),
    deleteStorageObject: vi.fn().mockResolvedValue(undefined),
    createPresignedDownloadUrl: vi.fn().mockResolvedValue("https://storage.test/q-download"),
  };
});

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";
import { copyStorageObject, createPresignedDownloadUrl, deleteStorageObject } from "../storage.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const otherToken = jwt.sign({ sub: "lawyer-b", role: "LAWYER" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const requestId = "33333333-3333-4333-8333-333333333333";
const submissionId = "44444444-4444-4444-8444-444444444444";
const base = `/api/cases/${caseId}/requests`;
const pendingSubmission = {
  id: submissionId,
  documentRequestId: requestId,
  storageKey: "quarantine/11111111-1111-4111-8111-111111111111",
  originalName: "passport.pdf",
  mimeType: "application/pdf",
  size: 2048,
  status: "PENDING_REVIEW",
  rejectionReason: null,
  documentId: null,
  submittedAt: new Date("2026-01-02T00:00:00.000Z"),
  reviewedAt: null,
};
const baseRequest = {
  id: requestId,
  caseId,
  lawyerId: "lawyer-a",
  clientId: "client-1",
  title: "Passport copy",
  description: "Colour scan, all pages.",
  dueDate: new Date("2027-01-01T00:00:00.000Z"),
  priority: "HIGH",
  status: "UPLOADED",
  reviewReason: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  client: { id: "client-1", name: "Ava Client" },
  submissions: [pendingSubmission],
};

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  copyStorageObject.mockResolvedValue(undefined);
  deleteStorageObject.mockResolvedValue(undefined);
  createPresignedDownloadUrl.mockResolvedValue("https://storage.test/q-download");
  prisma.auditLog.create.mockResolvedValue({});
  prisma.user.findUnique.mockImplementation(({ where: { id } }) => Promise.resolve({ id, role: "LAWYER" }));
  prisma.case.findFirst.mockResolvedValue({ id: caseId, clientId: "55555555-5555-4555-8555-555555555555" });
  prisma.documentRequest.create.mockResolvedValue({ ...baseRequest, status: "REQUESTED", submissions: [] });
  prisma.documentRequest.findMany.mockResolvedValue([baseRequest]);
  prisma.documentRequest.findFirst.mockResolvedValue(baseRequest);
  prisma.documentRequest.update.mockResolvedValue({ ...baseRequest, status: "CANCELLED" });
  prisma.auditLog.create.mockResolvedValue({});
  copyStorageObject.mockResolvedValue(undefined);
  deleteStorageObject.mockResolvedValue(undefined);
});

describe("lawyer document requests", () => {
  it("creates with recipient derived from the case client (mass-assignment safe)", async () => {
    const res = await request(app)
      .post(base)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ title: "Passport copy", clientId: "someone-else-11111111-1111-4111-8111-111111111111" });

    // mismatched recipient is rejected, not silently overridden
    expectErrorShape(res, 400, "VALIDATION_ERROR");

    const ok = await request(app)
      .post(base)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ title: "Passport copy", clientId: "55555555-5555-4555-8555-555555555555" });
    expect(ok.status).toBe(201);
    const data = prisma.documentRequest.create.mock.calls.at(-1)[0].data;
    expect(data).toMatchObject({ caseId, lawyerId: "lawyer-a", clientId: "55555555-5555-4555-8555-555555555555" });
  });

  it("404s creation/list for another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    expectErrorShape(
      await request(app).post(base).set("Authorization", `Bearer ${otherToken}`).send({ title: "X" }),
      404,
      "NOT_FOUND"
    );
    expectErrorShape(
      await request(app).get(base).set("Authorization", `Bearer ${otherToken}`),
      404,
      "NOT_FOUND"
    );
  });

  it("sanitizes storage keys from serialized submissions", async () => {
    const res = await request(app).get(base).set("Authorization", `Bearer ${lawyerToken}`);
    expect(res.status).toBe(200);
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("quarantine/");
    expect(serialized).not.toContain("storageKey");
    expect(res.body.data[0].submissions[0].originalName).toBe("passport.pdf");
  });

  it("accepts the pending submission into a private case document", async () => {
    const tx = {
      document: {
        create: vi.fn().mockResolvedValue({ id: "doc-9", originalName: "passport.pdf", sharedWithClient: false }),
      },
      documentRequestSubmission: { update: vi.fn().mockResolvedValue({}) },
      documentRequest: {
        update: vi.fn().mockResolvedValue({ ...baseRequest, status: "ACCEPTED", submissions: [{ ...pendingSubmission, status: "ACCEPTED" }] }),
      },
    };
    prisma.$transaction.mockImplementation(async (cb) => cb(tx));

    const res = await request(app)
      .post(`${base}/${requestId}/accept`)
      .set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.document.sharedWithClient).toBe(false);
    expect(copyStorageObject).toHaveBeenCalledTimes(1);
    expect(copyStorageObject.mock.calls[0][0]).toBe(pendingSubmission.storageKey);
    expect(copyStorageObject.mock.calls[0][1]).toMatch(new RegExp(`^cases/${caseId}/`));
    expect(deleteStorageObject).toHaveBeenCalledWith(pendingSubmission.storageKey);
    expect(tx.document.create.mock.calls[0][0].data.sharedWithClient).toBe(false);
  });

  it("rejects with a required reason and preserves the submission", async () => {
    const tx = {
      documentRequestSubmission: { update: vi.fn().mockResolvedValue({}) },
      documentRequest: {
        update: vi.fn().mockResolvedValue({
          ...baseRequest,
          status: "REJECTED",
          reviewReason: "Wrong pages.",
          submissions: [{ ...pendingSubmission, status: "REJECTED", rejectionReason: "Wrong pages." }],
        }),
      },
    };
    prisma.$transaction.mockImplementation(async (cb) => cb(tx));

    const missingReason = await request(app)
      .post(`${base}/${requestId}/reject`)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({});
    expectErrorShape(missingReason, 400, "VALIDATION_ERROR");

    const res = await request(app)
      .post(`${base}/${requestId}/reject`)
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ reason: "Wrong pages." });
    expect(res.status).toBe(200);
    expect(res.body.request.status).toBe("REJECTED");
    expect(res.body.request.reviewReason).toBe("Wrong pages.");
    expect(deleteStorageObject).not.toHaveBeenCalled();
  });

  it("cancels and requests replacement with state guards", async () => {
    const cancelled = await request(app)
      .post(`${base}/${requestId}/cancel`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.request.status).toBe("CANCELLED");

    prisma.documentRequest.findFirst.mockResolvedValue({ ...baseRequest, status: "REQUESTED" });
    const invalid = await request(app)
      .post(`${base}/${requestId}/request-replacement`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(invalid, 409, "INVALID_STATE");
  });

  it("signs a review download for the owning lawyer only", async () => {
    const res = await request(app)
      .get(`${base}/${requestId}/submissions/${submissionId}/download`)
      .set("Authorization", `Bearer ${lawyerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.downloadUrl).toContain("q-download");
  });
});
