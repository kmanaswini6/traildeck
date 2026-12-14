import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    client: { findFirst: vi.fn() },
    case: { findMany: vi.fn(), findFirst: vi.fn() },
    hearing: { findMany: vi.fn() },
    document: { findMany: vi.fn(), findFirst: vi.fn() },
  },
}));

vi.mock("../storage.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, createPresignedDownloadUrl: vi.fn() };
});

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";
import { createPresignedDownloadUrl } from "../storage.js";

const TEST_SECRET = "test-only-fake-secret";
const clientToken = jwt.sign({ sub: "portal-user-1", role: "CLIENT" }, TEST_SECRET);
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const documentId = "22222222-2222-4222-8222-222222222222";
const portalClient = { id: "client-1", lawyerId: "lawyer-a", name: "Ava Client" };

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: id === "portal-user-1" ? "CLIENT" : "LAWYER" })
  );
  prisma.client.findFirst.mockResolvedValue(portalClient);
  prisma.case.findMany.mockResolvedValue([
    { id: caseId, title: "Case A", caseNumber: "A-1", court: "County", status: "OPEN", createdAt: new Date(), updatedAt: new Date() },
  ]);
  prisma.case.findFirst.mockResolvedValue({
    id: caseId, title: "Case A", caseNumber: "A-1", court: "County", status: "OPEN", createdAt: new Date(), updatedAt: new Date(),
  });
  prisma.hearing.findMany.mockResolvedValue([
    { id: "h1", hearingDate: new Date("2999-01-15T09:00:00Z"), court: "County", purpose: "Trial", status: "SCHEDULED" },
  ]);
  prisma.document.findMany.mockResolvedValue([
    { id: documentId, originalName: "shared.pdf", mimeType: "application/pdf", size: 10, createdAt: new Date() },
  ]);
  prisma.document.findFirst.mockResolvedValue({
    objectKey: "cases/x/secret-key",
    originalName: "shared.pdf",
    mimeType: "application/pdf",
  });
  createPresignedDownloadUrl.mockResolvedValue("https://storage.example/download");
});

describe("portal cases", () => {
  it("lists only the linked client's cases for the linked lawyer", async () => {
    const res = await request(app).get("/api/portal/cases").set("Authorization", `Bearer ${clientToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(prisma.case.findMany.mock.calls[0][0].where).toEqual({
      clientId: "client-1",
      lawyerId: "lawyer-a",
    });
  });

  it("returns case detail with only SCHEDULED hearings and shared documents", async () => {
    const res = await request(app)
      .get(`/api/portal/cases/${caseId}`)
      .set("Authorization", `Bearer ${clientToken}`);

    expect(res.status).toBe(200);
    expect(res.body.case.title).toBe("Case A");
    expect(prisma.hearing.findMany.mock.calls[0][0].where).toMatchObject({ status: "SCHEDULED" });
    expect(prisma.hearing.findMany.mock.calls[0][0].select).not.toHaveProperty("notes");
    expect(prisma.document.findMany.mock.calls[0][0].where).toMatchObject({ sharedWithClient: true });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("lawyerId");
    expect(serialized).not.toContain("notes");
  });

  it("404s another client's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .get(`/api/portal/cases/${caseId}`)
      .set("Authorization", `Bearer ${clientToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });

  it("404s when the user has no linked client record", async () => {
    prisma.client.findFirst.mockResolvedValue(null);
    const res = await request(app).get("/api/portal/cases").set("Authorization", `Bearer ${clientToken}`);
    expectErrorShape(res, 404, "NOT_FOUND");
  });

  it("rejects lawyer tokens and unauthenticated requests", async () => {
    expectErrorShape(
      await request(app).get("/api/portal/cases").set("Authorization", `Bearer ${lawyerToken}`),
      403,
      "FORBIDDEN"
    );
    expectErrorShape(await request(app).get("/api/portal/cases"), 401, "UNAUTHENTICATED");
  });
});

describe("portal download", () => {
  it("signs a download only for an explicitly shared document", async () => {
    const res = await request(app)
      .get(`/api/portal/cases/${caseId}/documents/${documentId}/download`)
      .set("Authorization", `Bearer ${clientToken}`);

    expect(res.status).toBe(200);
    expect(res.body.downloadUrl).toBe("https://storage.example/download");
    expect(prisma.document.findFirst.mock.calls[0][0].where).toMatchObject({ sharedWithClient: true });
  });

  it("404s unshared or missing documents without signing", async () => {
    prisma.document.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .get(`/api/portal/cases/${caseId}/documents/${documentId}/download`)
      .set("Authorization", `Bearer ${clientToken}`);

    expectErrorShape(res, 404, "NOT_FOUND");
    expect(createPresignedDownloadUrl).not.toHaveBeenCalled();
  });
});
