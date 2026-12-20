import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    client: { findFirst: vi.fn() },
    case: { findMany: vi.fn(), findFirst: vi.fn() },
    hearing: { findMany: vi.fn() },
    document: { findMany: vi.fn(), findFirst: vi.fn() },
    documentRequest: { findMany: vi.fn(), findFirst: vi.fn() },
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
    { id: caseId, title: "Case A", caseNumber: "A-1", court: "County", type: "Civil", status: "OPEN", createdAt: new Date(), updatedAt: new Date(), lawyer: { name: "Advocate A" } },
  ]);
  prisma.case.findFirst.mockResolvedValue({
    id: caseId, title: "Case A", caseNumber: "A-1", court: "County", type: "Civil", status: "OPEN", createdAt: new Date(), updatedAt: new Date(), lawyer: { name: "Advocate A" },
  });
  prisma.documentRequest.findMany.mockResolvedValue([]);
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

  it("returns case detail with hearings (all statuses, no notes), a client-safe timeline, and shared documents", async () => {
    const res = await request(app)
      .get(`/api/portal/cases/${caseId}`)
      .set("Authorization", `Bearer ${clientToken}`);

    expect(res.status).toBe(200);
    expect(res.body.case.title).toBe("Case A");
    expect(res.body.case.lawyer).toEqual({ name: "Advocate A" });
    expect(prisma.hearing.findMany.mock.calls[0][0].where).not.toHaveProperty("status");
    expect(prisma.hearing.findMany.mock.calls[0][0].select).not.toHaveProperty("notes");
    expect(prisma.document.findMany.mock.calls[0][0].where).toMatchObject({ sharedWithClient: true });
    const timelineTypes = res.body.timeline.map((e) => e.type);
    expect(timelineTypes).toContain("case_created");
    expect(timelineTypes).toContain("hearing");
    expect(timelineTypes).toContain("document_shared");
    expect(timelineTypes).not.toContain("extracted_date");
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("lawyerId");
    expect(serialized).not.toContain("notes");
    expect(serialized).not.toContain("aiSummary");
    expect(serialized).not.toContain("structured");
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

describe("portal aggregates (dashboard/documents/hearings)", () => {
  const hearingWithCase = {
    id: "h1", hearingDate: new Date("2999-01-15T09:00:00Z"), court: "County",
    purpose: "Trial", status: "SCHEDULED",
    case: { id: caseId, title: "Case A", caseNumber: "A-1" },
  };

  it("dashboard counts only the linked client's cases and scopes hearings/requests", async () => {
    prisma.case.findMany.mockResolvedValue([
      { id: caseId, title: "Case A", caseNumber: "A-1", status: "OPEN", updatedAt: new Date(), lawyer: { name: "Advocate A" } },
      { id: "case-2", title: "Case B", caseNumber: "B-2", status: "CLOSED", updatedAt: new Date(), lawyer: { name: "Advocate A" } },
    ]);
    prisma.hearing.findMany.mockResolvedValue([hearingWithCase]);
    prisma.documentRequest.findMany.mockResolvedValue([
      { id: "r1", title: "ID proof", status: "REQUESTED", dueDate: new Date("2999-01-20T00:00:00.000Z"), createdAt: new Date(), case: { id: caseId, title: "Case A", caseNumber: "A-1" } },
    ]);

    const res = await request(app).get("/api/portal/dashboard").set("Authorization", `Bearer ${clientToken}`);

    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({
      totalCases: 2, activeCases: 1, upcomingHearings: 1, pendingDocumentRequests: 1,
    });
    expect(res.body.recentCases).toHaveLength(2);
    expect(res.body.upcomingHearings[0].caseTitle).toBe("Case A");
    expect(res.body.pendingRequests[0].caseNumber).toBe("A-1");
    expect(res.body.calendarEvents.map((e) => e.kind)).toEqual(
      expect.arrayContaining(["HEARING", "DOCUMENT_REQUEST"])
    );
    expect(res.body.calendarEvents.find((e) => e.kind === "HEARING")).toMatchObject({ title: "Trial", caseTitle: "Case A" });
    expect(prisma.hearing.findMany.mock.calls[0][0].where).toMatchObject({
      lawyerId: "lawyer-a",
      status: "SCHEDULED",
      case: { clientId: "client-1", lawyerId: "lawyer-a" },
    });
    expect(prisma.hearing.findMany.mock.calls[0][0].select).not.toHaveProperty("notes");
    // Second hearing query feeds the calendar: must be scoped identically.
    expect(prisma.hearing.findMany.mock.calls[1][0].where).toMatchObject({
      lawyerId: "lawyer-a",
      status: { not: "CANCELLED" },
      case: { clientId: "client-1", lawyerId: "lawyer-a" },
    });
    expect(prisma.hearing.findMany.mock.calls[1][0].select).not.toHaveProperty("notes");
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("lawyerId");
    expect(serialized).not.toContain("notes");
  });

  it("documents lists only shared documents across the client's cases, without structured content", async () => {
    prisma.document.findMany.mockResolvedValue([
      { id: documentId, originalName: "shared.pdf", mimeType: "application/pdf", size: 10, createdAt: new Date(), structured: { secret: true }, case: { id: caseId, title: "Case A", caseNumber: "A-1" } },
    ]);

    const res = await request(app).get("/api/portal/documents").set("Authorization", `Bearer ${clientToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].caseTitle).toBe("Case A");
    expect(prisma.document.findMany.mock.calls[0][0].where).toMatchObject({
      sharedWithClient: true,
      case: { clientId: "client-1", lawyerId: "lawyer-a" },
    });
    expect(JSON.stringify(res.body)).not.toContain("secret");
  });

  it("hearings returns all statuses for the client's cases without notes", async () => {
    prisma.hearing.findMany.mockResolvedValue([hearingWithCase]);

    const res = await request(app).get("/api/portal/hearings").set("Authorization", `Bearer ${clientToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data[0].caseTitle).toBe("Case A");
    expect(prisma.hearing.findMany.mock.calls[0][0].where).toMatchObject({
      lawyerId: "lawyer-a",
      case: { clientId: "client-1", lawyerId: "lawyer-a" },
    });
    expect(prisma.hearing.findMany.mock.calls[0][0].select).not.toHaveProperty("notes");
    expect(JSON.stringify(res.body)).not.toContain("lawyerId");
  });

  it("rejects lawyer tokens on the aggregate endpoints", async () => {
    expectErrorShape(
      await request(app).get("/api/portal/dashboard").set("Authorization", `Bearer ${lawyerToken}`),
      403, "FORBIDDEN"
    );
    expectErrorShape(
      await request(app).get("/api/portal/hearings").set("Authorization", `Bearer ${lawyerToken}`),
      403, "FORBIDDEN"
    );
  });
});

describe("portal document requests (case labels)", () => {
  it("includes caseTitle/caseNumber on each presented request", async () => {
    prisma.documentRequest.findMany.mockResolvedValue([
      {
        id: "r1", caseId, title: "ID proof", description: null, dueDate: null,
        priority: "NORMAL", status: "REQUESTED", reviewReason: null,
        createdAt: new Date(), updatedAt: new Date(), submissions: [],
        case: { title: "Case A", caseNumber: "A-1" },
      },
    ]);

    const res = await request(app).get("/api/portal/requests").set("Authorization", `Bearer ${clientToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ caseTitle: "Case A", caseNumber: "A-1" });
    expect(prisma.documentRequest.findMany.mock.calls[0][0].where).toMatchObject({
      clientId: "client-1", lawyerId: "lawyer-a",
    });
    expect(JSON.stringify(res.body)).not.toContain("lawyerId");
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
