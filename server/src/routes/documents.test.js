import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../storage.js", () => ({
  createPresignedUploadUrl: vi.fn(),
  createPresignedDownloadUrl: vi.fn(),
  assertObjectUploaded: vi.fn(),
  deleteStorageObject: vi.fn(),
  STORAGE_URL_EXPIRY_SECONDS: 300,
}));

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    document: {
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { Prisma } from "@prisma/client";
import { app } from "../app.js";
import { prisma } from "../prisma.js";
import {
  assertObjectUploaded,
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  deleteStorageObject,
} from "../storage.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerAToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const lawyerBToken = jwt.sign({ sub: "lawyer-b", role: "LAWYER" }, TEST_SECRET);
const clientRoleToken = jwt.sign({ sub: "user-9", role: "CLIENT" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const otherCaseId = "33333333-3333-4333-8333-333333333333";
const documentId = "22222222-2222-4222-8222-222222222222";
const uploadBody = { originalName: "evidence.pdf", mimeType: "application/pdf", size: 1024 };
const baseDocument = {
  id: documentId,
  originalName: "evidence.pdf",
  mimeType: "application/pdf",
  size: 1024,
  caseId,
  createdAt: new Date("2026-12-11T00:00:00.000Z"),
  updatedAt: new Date("2026-12-11T00:00:00.000Z"),
};
const DOCUMENT_KEYS = ["caseId", "createdAt", "id", "mimeType", "originalName", "size", "updatedAt"];

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

async function getUploadToken(token = lawyerAToken, id = caseId) {
  const response = await request(app)
    .post(`/api/cases/${id}/documents/upload-url`)
    .set("Authorization", `Bearer ${token}`)
    .send(uploadBody);
  expect(response.status).toBe(200);
  return response.body.uploadToken;
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: "LAWYER" })
  );
  prisma.case.findFirst.mockResolvedValue({ id: caseId });
  createPresignedUploadUrl.mockResolvedValue("https://storage.test/upload");
  createPresignedDownloadUrl.mockResolvedValue("https://storage.test/download");
  assertObjectUploaded.mockResolvedValue(undefined);
  deleteStorageObject.mockResolvedValue(undefined);
});

describe("document upload URL authorization and validation", () => {
  it("returns a signed PUT URL for an owned case without exposing storage paths", async () => {
    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/upload-url`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send(uploadBody);

    expect(res.status).toBe(200);
    expect(res.body.uploadUrl).toBe("https://storage.test/upload");
    expect(res.body.expiresIn).toBe(300);
    expect(res.body).not.toHaveProperty("objectKey");
    expect(prisma.case.findFirst.mock.calls[0][0].where).toEqual({ id: caseId, lawyerId: "lawyer-a" });

    const call = createPresignedUploadUrl.mock.calls[0][0];
    expect(call.objectKey).toMatch(new RegExp(`^cases/${caseId}/`));
    expect(call.objectKey).not.toContain("evidence.pdf");
    const payload = jwt.verify(res.body.uploadToken, TEST_SECRET);
    expect(payload.objectKey).toBe(call.objectKey);
    expect(payload.caseId).toBe(caseId);
  });

  it("returns 404 for another lawyer's case without calling S3", async () => {
    prisma.case.findFirst.mockResolvedValue(null);

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/upload-url`)
      .set("Authorization", `Bearer ${lawyerBToken}`)
      .send(uploadBody);

    expectErrorShape(res, 404, "NOT_FOUND");
    expect(createPresignedUploadUrl).not.toHaveBeenCalled();
  });

  it.each([
    ["bad extension", { ...uploadBody, originalName: "payload.exe" }],
    ["bad MIME", { ...uploadBody, mimeType: "text/plain" }],
    ["oversized", { ...uploadBody, size: 10 * 1024 * 1024 + 1 }],
  ])("returns 400 for %s", async (_label, body) => {
    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/upload-url`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send(body);
    expectErrorShape(res, 400, "VALIDATION_ERROR");
    expect(createPresignedUploadUrl).not.toHaveBeenCalled();
  });

  it("returns 503 when storage is not configured", async () => {
    createPresignedUploadUrl.mockRejectedValue(
      Object.assign(new Error("missing config"), { code: "STORAGE_NOT_CONFIGURED" })
    );

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/upload-url`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send(uploadBody);

    expectErrorShape(res, 503, "STORAGE_NOT_CONFIGURED");
  });

  it("returns 401 with no token and 403 for CLIENT role", async () => {
    const unauthenticated = await request(app).post(`/api/cases/${caseId}/documents/upload-url`).send(uploadBody);
    expectErrorShape(unauthenticated, 401, "UNAUTHENTICATED");

    const forbidden = await request(app)
      .post(`/api/cases/${caseId}/documents/upload-url`)
      .set("Authorization", `Bearer ${clientRoleToken}`)
      .send(uploadBody);
    expectErrorShape(forbidden, 403, "FORBIDDEN");
  });
});

describe("document upload completion", () => {
  it("verifies the uploaded object and stores its metadata", async () => {
    const uploadToken = await getUploadToken();
    prisma.document.create.mockResolvedValue(baseDocument);

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/complete`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ uploadToken });

    expect(res.status).toBe(201);
    expect(Object.keys(res.body.document).sort()).toEqual(DOCUMENT_KEYS);
    expect(assertObjectUploaded).toHaveBeenCalledTimes(1);
    const data = prisma.document.create.mock.calls[0][0].data;
    expect(data.caseId).toBe(caseId);
    expect(data.originalName).toBe("evidence.pdf");
    expect(data.objectKey).toMatch(new RegExp(`^cases/${caseId}/`));
  });

  it("rejects an invalid or wrong-case upload token", async () => {
    const wrongCaseToken = await getUploadToken(lawyerAToken, otherCaseId);

    const wrongCase = await request(app)
      .post(`/api/cases/${caseId}/documents/complete`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ uploadToken: wrongCaseToken });
    expectErrorShape(wrongCase, 400, "INVALID_UPLOAD_TOKEN");

    const invalid = await request(app)
      .post(`/api/cases/${caseId}/documents/complete`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ uploadToken: "garbage" });
    expectErrorShape(invalid, 400, "INVALID_UPLOAD_TOKEN");
    expect(prisma.document.create).not.toHaveBeenCalled();
  });

  it("returns 400 when storage does not contain the uploaded object", async () => {
    const uploadToken = await getUploadToken();
    assertObjectUploaded.mockRejectedValue(
      Object.assign(new Error("missing object"), { code: "UPLOAD_NOT_FOUND" })
    );

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/complete`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ uploadToken });

    expectErrorShape(res, 400, "UPLOAD_NOT_FOUND");
    expect(prisma.document.create).not.toHaveBeenCalled();
  });

  it("rejects content that contradicts the declared type and removes the object", async () => {
    const uploadToken = await getUploadToken();
    assertObjectUploaded.mockRejectedValue(
      Object.assign(new Error("File contents do not match the approved file type."), {
        code: "UPLOAD_MISMATCH",
      })
    );

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/complete`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ uploadToken });

    expectErrorShape(res, 400, "UPLOAD_MISMATCH");
    const payload = jwt.verify(uploadToken, TEST_SECRET);
    expect(deleteStorageObject).toHaveBeenCalledTimes(1);
    expect(deleteStorageObject).toHaveBeenCalledWith(payload.objectKey);
    expect(prisma.document.create).not.toHaveBeenCalled();
  });

  it("maps duplicate metadata to 409", async () => {
    const uploadToken = await getUploadToken();
    prisma.document.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "6.19.0" })
    );

    const res = await request(app)
      .post(`/api/cases/${caseId}/documents/complete`)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ uploadToken });

    expectErrorShape(res, 409, "DOCUMENT_EXISTS");
  });
});

describe("document listing, download, and deletion", () => {
  it("lists only documents from the owned case without object keys", async () => {
    prisma.document.findMany.mockResolvedValue([baseDocument]);

    const res = await request(app)
      .get(`/api/cases/${caseId}/documents`)
      .set("Authorization", `Bearer ${lawyerAToken}`);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data[0]).sort()).toEqual(DOCUMENT_KEYS);
    expect(prisma.document.findMany.mock.calls[0][0].where).toEqual({ caseId });
  });

  it("returns a short-lived download URL for an owned document", async () => {
    prisma.document.findFirst.mockResolvedValue({
      objectKey: `cases/${caseId}/generated`,
      originalName: "evidence.pdf",
      mimeType: "application/pdf",
    });

    const res = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/download`)
      .set("Authorization", `Bearer ${lawyerAToken}`);

    expect(res.status).toBe(200);
    expect(res.body.downloadUrl).toBe("https://storage.test/download");
    expect(res.body.expiresIn).toBe(300);
    expect(prisma.document.findFirst.mock.calls[0][0].where).toEqual({ id: documentId, caseId });
  });

  it("returns 404 for a missing document and 400 for a malformed id", async () => {
    prisma.document.findFirst.mockResolvedValue(null);
    const missing = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/download`)
      .set("Authorization", `Bearer ${lawyerAToken}`);
    expectErrorShape(missing, 404, "NOT_FOUND");

    const malformed = await request(app)
      .get(`/api/cases/${caseId}/documents/not-a-uuid/download`)
      .set("Authorization", `Bearer ${lawyerAToken}`);
    expectErrorShape(malformed, 400, "VALIDATION_ERROR");
  });

  it("deletes the storage object before deleting metadata", async () => {
    prisma.document.findFirst.mockResolvedValue({ id: documentId, objectKey: "generated-key" });
    prisma.document.delete.mockResolvedValue(baseDocument);

    const res = await request(app)
      .delete(`/api/cases/${caseId}/documents/${documentId}`)
      .set("Authorization", `Bearer ${lawyerAToken}`);

    expect(res.status).toBe(204);
    expect(deleteStorageObject).toHaveBeenCalledWith("generated-key");
    expect(prisma.document.delete).toHaveBeenCalledWith({ where: { id: documentId } });
  });

  it("preserves metadata when storage deletion fails", async () => {
    prisma.document.findFirst.mockResolvedValue({ id: documentId, objectKey: "generated-key" });
    deleteStorageObject.mockRejectedValue(new Error("simulated-s3-delete-failure"));

    const res = await request(app)
      .delete(`/api/cases/${caseId}/documents/${documentId}`)
      .set("Authorization", `Bearer ${lawyerAToken}`);

    expectErrorShape(res, 500, "INTERNAL_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("simulated-s3-delete-failure");
    expect(prisma.document.delete).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/cases/:caseId/documents/:documentId/sharing", () => {
  const sharingUrl = `/api/cases/${caseId}/documents/${documentId}/sharing`;

  it("toggles sharedWithClient and returns only id + flag", async () => {
    prisma.document.findFirst.mockResolvedValue({ id: documentId });
    prisma.document.update.mockResolvedValue({ id: documentId, sharedWithClient: true });

    const res = await request(app)
      .patch(sharingUrl)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ sharedWithClient: true });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ documentId, sharedWithClient: true });
    expect(JSON.stringify(res.body)).not.toContain("objectKey");
  });

  it("validates the boolean body", async () => {
    const res = await request(app)
      .patch(sharingUrl)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ sharedWithClient: "yes" });
    expectErrorShape(res, 400, "VALIDATION_ERROR");
    expect(prisma.document.update).not.toHaveBeenCalled();
  });

  it("404s for another lawyer's case via ownership middleware", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .patch(sharingUrl)
      .set("Authorization", `Bearer ${lawyerBToken}`)
      .send({ sharedWithClient: true });
    expectErrorShape(res, 404, "NOT_FOUND");
  });

  it("404s when the document is not in the case", async () => {
    prisma.document.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .patch(sharingUrl)
      .set("Authorization", `Bearer ${lawyerAToken}`)
      .send({ sharedWithClient: true });
    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.document.update).not.toHaveBeenCalled();
  });
});
