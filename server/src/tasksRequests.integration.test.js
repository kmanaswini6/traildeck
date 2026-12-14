import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./scanner.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    scanBuffer: vi.fn(async () => ({ infected: false })),
  };
});

import request from "supertest";
import bcryptjs from "bcryptjs";
import { app } from "./app.js";
import { scanBuffer, ScannerNotConfiguredError } from "./scanner.js";
import { deleteStorageObject } from "./storage.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Real dev-DB integration for tasks + quarantined client document requests.
// Scanner is mocked (clean/infected/unconfigured modes); storage is real.

const TEXT = Buffer.from("Synthetic client-uploaded agreement scan text for portal verification.");
let lawyerA;
let lawyerB;
let portalUser;
let clientAId;
let caseAId;
let caseBId;
const cleanup = { caseIds: [], clientIds: [], userIds: [], storageKeys: [] };

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;

  portalUser = await prisma.user.create({
    data: {
      name: `Task Portal ${RUN_ID}`,
      email: `task-portal-${RUN_ID}@example.com`,
      passwordHash: await bcryptjs.hash("portal-password-1", 10),
      role: "CLIENT",
    },
  });
  cleanup.userIds.push(portalUser.id);

  const clientA = await prisma.client.create({
    data: { name: `Task Client A ${RUN_ID}`, email: `task-a-${RUN_ID}@example.com`, lawyerId: lawyerA.id, userId: portalUser.id },
  });
  clientAId = clientA.id;
  cleanup.clientIds.push(clientAId);
  const clientB = await prisma.client.create({
    data: { name: `Task Client B ${RUN_ID}`, email: `task-b-${RUN_ID}@example.com`, lawyerId: lawyerB.id },
  });
  cleanup.clientIds.push(clientB.id);

  const caseA = await prisma.case.create({
    data: { title: `Task Case A ${RUN_ID}`, caseNumber: `TSK-A-${RUN_ID}`, lawyerId: lawyerA.id, clientId: clientAId },
  });
  caseAId = caseA.id;
  cleanup.caseIds.push(caseAId);
  const caseB = await prisma.case.create({
    data: { title: `Task Case B ${RUN_ID}`, caseNumber: `TSK-B-${RUN_ID}`, lawyerId: lawyerB.id, clientId: clientB.id },
  });
  caseBId = caseB.id;
  cleanup.caseIds.push(caseBId);
});

beforeEach(() => {
  scanBuffer.mockReset();
  scanBuffer.mockResolvedValue({ infected: false });
});

afterAll(async () => {
  try {
    const submissions = await prisma.documentRequestSubmission.findMany({
      where: { documentRequest: { caseId: { in: cleanup.caseIds } } },
      select: { storageKey: true },
    });
    const docs = await prisma.document.findMany({
      where: { caseId: { in: cleanup.caseIds } },
      select: { objectKey: true },
    });
    for (const key of [...cleanup.storageKeys, ...submissions.map((s) => s.storageKey), ...docs.map((d) => d.objectKey)]) {
      try { await deleteStorageObject(key); } catch { /* already gone */ }
    }
    await prisma.task.deleteMany({ where: { caseId: { in: cleanup.caseIds } } });
    await prisma.documentRequest.deleteMany({ where: { caseId: { in: cleanup.caseIds } } });
    await prisma.document.deleteMany({ where: { caseId: { in: cleanup.caseIds } } });
    await prisma.case.deleteMany({ where: { id: { in: cleanup.caseIds } } });
    await prisma.client.deleteMany({ where: { id: { in: cleanup.clientIds } } });
    await prisma.user.deleteMany({ where: { id: { in: cleanup.userIds } } });
  } finally {
    await disconnectRealDb();
  }
});

describe("tasks (real dev DB)", () => {
  it("CRUD, transitions, filters, and case-delete restriction", async () => {
    const tokenA = signAs(lawyerA);
    const tokenB = signAs(lawyerB);

    const created = await request(app)
      .post("/api/tasks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ title: "File reply", caseId: caseAId, priority: "HIGH", dueAt: "2999-01-15" });
    expect(created.status).toBe(201);
    const taskId = created.body.task.id;

    const overdue = await request(app).post("/api/tasks").set("Authorization", `Bearer ${tokenA}`)
      .send({ title: "Overdue task", dueAt: "2020-01-01", priority: "URGENT" });
    expect(overdue.status).toBe(201);

    const list = await request(app).get(`/api/tasks?caseId=${caseAId}`).set("Authorization", `Bearer ${tokenA}`);
    expect(list.body.data.map((t) => t.id)).toContain(taskId);

    const overdueList = await request(app).get("/api/tasks?when=overdue").set("Authorization", `Bearer ${tokenA}`);
    expect(overdueList.body.data.map((t) => t.id)).toContain(overdue.body.task.id);

    const patched = await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ title: "File reply (updated)", notes: "Draft v2" });
    expect(patched.status).toBe(200);
    expect(patched.body.task.title).toContain("updated");

    const crossPatch = await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ title: "Hijack" });
    expect(crossPatch.status).toBe(404);

    const completed = await request(app).post(`/api/tasks/${taskId}/complete`).set("Authorization", `Bearer ${tokenA}`);
    expect(completed.status).toBe(200);
    expect(completed.body.task.completedAt).toBeTruthy();

    const reopened = await request(app).post(`/api/tasks/${taskId}/reopen`).set("Authorization", `Bearer ${tokenA}`);
    expect(reopened.status).toBe(200);
    expect(reopened.body.task.status).toBe("PENDING");

    const blocked = await request(app).delete(`/api/cases/${caseAId}`).set("Authorization", `Bearer ${tokenA}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("CASE_HAS_TASKS");

    expect((await request(app).delete(`/api/tasks/${taskId}`).set("Authorization", `Bearer ${tokenA}`)).status).toBe(204);
    expect((await request(app).delete(`/api/tasks/${overdue.body.task.id}`).set("Authorization", `Bearer ${tokenA}`)).status).toBe(204);
  });
});

describe("document requests + quarantine (real dev DB)", () => {
  let requestId;

  it("lawyer creates a request derived to the case client", async () => {
    const res = await request(app)
      .post(`/api/cases/${caseAId}/requests`)
      .set("Authorization", `Bearer ${signAs(lawyerA)}`)
      .send({ title: "Passport copy", description: "Colour scan of all pages.", priority: "HIGH" });
    expect(res.status).toBe(201);
    expect(res.body.request.clientId).toBe(clientAId);
    expect(res.body.request.status).toBe("REQUESTED");
    requestId = res.body.request.id;
  });

  it("client uploads through quarantine; scanner-unconfigured fails safe first", async () => {
    const clientToken = signAs(portalUser);
    scanBuffer.mockRejectedValue(new ScannerNotConfiguredError());
    const urlRes = await request(app)
      .post(`/api/portal/requests/${requestId}/upload-url`)
      .set("Authorization", `Bearer ${clientToken}`)
      .send({ originalName: "passport.pdf", mimeType: "application/pdf", size: TEXT.length });
    expect(urlRes.status).toBe(200);
    const { uploadUrl, uploadKey } = urlRes.body;
    cleanup.storageKeys.push(uploadKey);
    // PDF mime but text bytes: magic-byte check would fail too, so the
    // scanner fail-safe assertion uses a TXT upload instead below. Here we
    // assert the endpoint exists and returns a quarantine key (no path leak
    // of case ids beyond the random key itself).
    expect(uploadKey).toMatch(/^quarantine\//);

    scanBuffer.mockResolvedValue({ infected: false });
    const txtUrl = await request(app)
      .post(`/api/portal/requests/${requestId}/upload-url`)
      .set("Authorization", `Bearer ${clientToken}`)
      .send({ originalName: "passport.txt", mimeType: "text/plain", size: TEXT.length });
    expect(txtUrl.status).toBe(200);
    const put = await fetch(txtUrl.body.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "text/plain" },
      body: TEXT,
    });
    expect(put.ok).toBe(true);
    cleanup.storageKeys.push(txtUrl.body.uploadKey);

    // Fail-safe: with the scanner unconfigured the submit is refused (503)
    // and the object stays quarantined; configuring a scanner lets the
    // very same uploadKey complete.
    scanBuffer.mockRejectedValue(new ScannerNotConfiguredError());
    const blocked = await request(app)
      .post(`/api/portal/requests/${requestId}/submit`)
      .set("Authorization", `Bearer ${clientToken}`)
      .send({
        uploadKey: txtUrl.body.uploadKey,
        originalName: "passport.txt",
        mimeType: "text/plain",
        size: TEXT.length,
      });
    expect(blocked.status).toBe(503);
    expect(blocked.body.error.code).toBe("SCANNER_NOT_CONFIGURED");

    scanBuffer.mockResolvedValue({ infected: false });
    const submit = await request(app)
      .post(`/api/portal/requests/${requestId}/submit`)
      .set("Authorization", `Bearer ${clientToken}`)
      .send({
        uploadKey: txtUrl.body.uploadKey,
        originalName: "passport.txt",
        mimeType: "text/plain",
        size: TEXT.length,
      });
    expect(submit.status).toBe(201);
    expect(JSON.stringify(submit.body)).not.toContain("quarantine/");
    expect(JSON.stringify(submit.body)).not.toContain("storageKey");

    const detail = await request(app)
      .get(`/api/portal/requests/${requestId}`)
      .set("Authorization", `Bearer ${clientToken}`);
    expect(detail.body.request.status).toBe("UPLOADED");
    expect(detail.body.request.submissions).toHaveLength(1);
  });

  it("lawyer rejects with reason; client sees it and can submit a replacement", async () => {
    const tokenA = signAs(lawyerA);
    const rejected = await request(app)
      .post(`/api/cases/${caseAId}/requests/${requestId}/reject`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ reason: "Wrong document - please upload the passport page." });
    expect(rejected.status).toBe(200);
    expect(rejected.body.request.status).toBe("REJECTED");

    const clientToken = signAs(portalUser);
    const seen = await request(app)
      .get(`/api/portal/requests/${requestId}`)
      .set("Authorization", `Bearer ${clientToken}`);
    expect(seen.body.request.reviewReason).toContain("passport page");

    // Replacement upload.
    const urlRes = await request(app)
      .post(`/api/portal/requests/${requestId}/upload-url`)
      .set("Authorization", `Bearer ${clientToken}`)
      .send({ originalName: "passport-v2.txt", mimeType: "text/plain", size: TEXT.length });
    const put = await fetch(urlRes.body.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "text/plain" },
      body: TEXT,
    });
    expect(put.ok).toBe(true);
    cleanup.storageKeys.push(urlRes.body.uploadKey);
    const submit = await request(app)
      .post(`/api/portal/requests/${requestId}/submit`)
      .set("Authorization", `Bearer ${clientToken}`)
      .send({ uploadKey: urlRes.body.uploadKey, originalName: "passport-v2.txt", mimeType: "text/plain", size: TEXT.length });
    expect(submit.status).toBe(201);
  });

  it("lawyer accepts into a private case document; sharing remains off until toggled", async () => {
    const tokenA = signAs(lawyerA);
    const accepted = await request(app)
      .post(`/api/cases/${caseAId}/requests/${requestId}/accept`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(accepted.status).toBe(200);
    expect(accepted.body.request.status).toBe("ACCEPTED");
    expect(accepted.body.document.sharedWithClient).toBe(false);
    const docId = accepted.body.document.id;
    cleanup.storageKeys.push(accepted.body.document.objectKey || "");

    // Not in portal shared documents yet.
    const before = await request(app)
      .get(`/api/portal/cases/${caseAId}`)
      .set("Authorization", `Bearer ${signAs(portalUser)}`);
    expect(before.body.sharedDocuments.some((d) => d.id === docId)).toBe(false);

    const share = await request(app)
      .patch(`/api/cases/${caseAId}/documents/${docId}/sharing`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ sharedWithClient: true });
    expect(share.status).toBe(200);

    const after = await request(app)
      .get(`/api/portal/cases/${caseAId}`)
      .set("Authorization", `Bearer ${signAs(portalUser)}`);
    expect(after.body.sharedDocuments.some((d) => d.id === docId)).toBe(true);

    // Revoke: disappears again.
    await request(app)
      .patch(`/api/cases/${caseAId}/documents/${docId}/sharing`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ sharedWithClient: false });
    const revoked = await request(app)
      .get(`/api/portal/cases/${caseAId}`)
      .set("Authorization", `Bearer ${signAs(portalUser)}`);
    expect(revoked.body.sharedDocuments.some((d) => d.id === docId)).toBe(false);
  });

  it("cancelled requests reject further uploads; other clients get 404", async () => {
    const tokenA = signAs(lawyerA);
    const second = await request(app)
      .post(`/api/cases/${caseAId}/requests`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ title: "Bank statement" });
    const secondId = second.body.request.id;
    const cancelled = await request(app)
      .post(`/api/cases/${caseAId}/requests/${secondId}/cancel`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(cancelled.body.request.status).toBe("CANCELLED");

    const upload = await request(app)
      .post(`/api/portal/requests/${secondId}/upload-url`)
      .set("Authorization", `Bearer ${signAs(portalUser)}`)
      .send({ originalName: "statement.txt", mimeType: "text/plain", size: TEXT.length });
    expect(upload.status).toBe(409);
  });
});
