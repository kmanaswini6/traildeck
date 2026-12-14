import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";
import { deleteStorageObject } from "./storage.js";
import { disconnectRealDb, getLawyerFixtures, prisma, RUN_ID, signAs } from "./test-support/realDb.js";

// Real dev-DB client-portal integration. Requires migration
// 20261221120000. Two lawyers (fixtures) x two clients. Uploads go through
// the real storage flow; everything created is cleaned up in afterAll.

const TEXT = Buffer.from("Portal shared document body text for download verification.");
let lawyerA;
let lawyerB;
let clientAId;
let clientBId;
let caseAId;
let caseBId;
let sharedDocId;
let unsharedDocId;
let sharedObjectKey;
let unsharedObjectKey;
let portalTokenA;
let portalTokenB;
const createdUserIds = [];

async function uploadTextDocument({ token, caseId, name }) {
  const upload = await request(app)
    .post(`/api/cases/${caseId}/documents/upload-url`)
    .set("Authorization", `Bearer ${token}`)
    .send({ originalName: name, mimeType: "text/plain", size: TEXT.length });
  expect(upload.status).toBe(200);
  const objectKey = JSON.parse(
    Buffer.from(upload.body.uploadToken.split(".")[1], "base64url").toString("utf8")
  ).objectKey;
  const put = await fetch(upload.body.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "text/plain" },
    body: TEXT,
  });
  expect(put.ok).toBe(true);
  const complete = await request(app)
    .post(`/api/cases/${caseId}/documents/complete`)
    .set("Authorization", `Bearer ${token}`)
    .send({ uploadToken: upload.body.uploadToken });
  expect(complete.status).toBe(201);
  return { id: complete.body.document.id, objectKey };
}

async function inviteAndAccept({ clientId, lawyerToken }) {
  const invite = await request(app)
    .post(`/api/clients/${clientId}/invite`)
    .set("Authorization", `Bearer ${lawyerToken}`);
  expect(invite.status).toBe(201);
  const accepted = await request(app)
    .post("/api/auth/accept-invite")
    .send({ token: invite.body.token, password: "portal-password-1" });
  expect(accepted.status).toBe(201);
  createdUserIds.push(accepted.body.user.id);
  return accepted.body.token;
}

beforeAll(async () => {
  const fixtures = await getLawyerFixtures();
  lawyerA = fixtures.lawyerA;
  lawyerB = fixtures.lawyerB;
  const tokenA = signAs(lawyerA);
  const tokenB = signAs(lawyerB);

  const clientA = await prisma.client.create({
    data: { name: `Portal Client A ${RUN_ID}`, email: `portal-a-${RUN_ID}@example.com`, lawyerId: lawyerA.id },
  });
  clientAId = clientA.id;
  const caseA = await prisma.case.create({
    data: { title: `Portal Case A ${RUN_ID}`, caseNumber: `PT-A-${RUN_ID}`, court: "County Court", lawyerId: lawyerA.id, clientId: clientAId },
  });
  caseAId = caseA.id;

  const clientB = await prisma.client.create({
    data: { name: `Portal Client B ${RUN_ID}`, email: `portal-b-${RUN_ID}@example.com`, lawyerId: lawyerB.id },
  });
  clientBId = clientB.id;
  const caseB = await prisma.case.create({
    data: { title: `Portal Case B ${RUN_ID}`, caseNumber: `PT-B-${RUN_ID}`, lawyerId: lawyerB.id, clientId: clientBId },
  });
  caseBId = caseB.id;

  const shared = await uploadTextDocument({ token: tokenA, caseId: caseAId, name: "shared.txt" });
  sharedDocId = shared.id;
  sharedObjectKey = shared.objectKey;
  const unshared = await uploadTextDocument({ token: tokenA, caseId: caseAId, name: "private.txt" });
  unsharedDocId = unshared.id;
  unsharedObjectKey = unshared.objectKey;

  // Lawyer shares only the first document.
  const share = await request(app)
    .patch(`/api/cases/${caseAId}/documents/${sharedDocId}/sharing`)
    .set("Authorization", `Bearer ${tokenA}`)
    .send({ sharedWithClient: true });
  expect(share.status).toBe(200);
  expect(share.body.sharedWithClient).toBe(true);
  expect(JSON.stringify(share.body)).not.toContain("objectKey");

  await prisma.hearing.create({
    data: {
      caseId: caseAId,
      lawyerId: lawyerA.id,
      hearingDate: new Date("2999-01-15T09:00:00Z"),
      court: "County Court",
      purpose: "Trial",
      notes: "SECRET-LAWYER-NOTES",
      status: "SCHEDULED",
    },
  });
  await prisma.hearing.create({
    data: {
      caseId: caseAId,
      lawyerId: lawyerA.id,
      hearingDate: new Date("2020-01-15T09:00:00Z"),
      purpose: "Completed past hearing",
      status: "COMPLETED",
    },
  });

  portalTokenA = await inviteAndAccept({ clientId: clientAId, lawyerToken: tokenA });
  portalTokenB = await inviteAndAccept({ clientId: clientBId, lawyerToken: tokenB });
});

afterAll(async () => {
  try {
    await prisma.document.deleteMany({ where: { caseId: { in: [caseAId, caseBId] } } });
    for (const key of [sharedObjectKey, unsharedObjectKey]) {
      if (key) {
        try { await deleteStorageObject(key); } catch { /* already gone */ }
      }
    }
    await prisma.hearing.deleteMany({ where: { caseId: { in: [caseAId, caseBId] } } });
    await prisma.clientInvite.deleteMany({ where: { clientId: { in: [clientAId, clientBId] } } });
    await prisma.case.deleteMany({ where: { id: { in: [caseAId, caseBId] } } });
    await prisma.client.deleteMany({ where: { id: { in: [clientAId, clientBId] } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  } finally {
    await disconnectRealDb();
  }
});

describe("client portal (real dev DB)", () => {
  it("lists only own cases and detail shows scheduled hearings + shared docs only", async () => {
    const list = await request(app)
      .get("/api/portal/cases")
      .set("Authorization", `Bearer ${portalTokenA}`);
    expect(list.status).toBe(200);
    expect(list.body.data.map((c) => c.id)).toEqual([caseAId]);

    const detail = await request(app)
      .get(`/api/portal/cases/${caseAId}`)
      .set("Authorization", `Bearer ${portalTokenA}`);
    expect(detail.status).toBe(200);
    expect(detail.body.case.title).toContain("Portal Case A");
    expect(detail.body.hearings).toHaveLength(1);
    expect(detail.body.hearings[0].purpose).toBe("Trial");
    expect(detail.body.sharedDocuments.map((d) => d.id)).toEqual([sharedDocId]);

    const serialized = JSON.stringify(detail.body);
    expect(serialized).not.toContain("SECRET-LAWYER-NOTES");
    expect(serialized).not.toContain("lawyerId");
    expect(serialized).not.toContain(unsharedDocId);
    expect(serialized).not.toContain("notes");
  });

  it("downloads shared documents and 404s unshared ones", async () => {
    const ok = await request(app)
      .get(`/api/portal/cases/${caseAId}/documents/${sharedDocId}/download`)
      .set("Authorization", `Bearer ${portalTokenA}`);
    expect(ok.status).toBe(200);
    const fetched = await fetch(ok.body.downloadUrl);
    expect(fetched.ok).toBe(true);
    expect(Buffer.from(await fetched.arrayBuffer()).equals(TEXT)).toBe(true);

    const denied = await request(app)
      .get(`/api/portal/cases/${caseAId}/documents/${unsharedDocId}/download`)
      .set("Authorization", `Bearer ${portalTokenA}`);
    expect(denied.status).toBe(404);
  });

  it("isolates clients from each other across lawyers", async () => {
    const crossDetail = await request(app)
      .get(`/api/portal/cases/${caseAId}`)
      .set("Authorization", `Bearer ${portalTokenB}`);
    expect(crossDetail.status).toBe(404);

    const crossDownload = await request(app)
      .get(`/api/portal/cases/${caseAId}/documents/${sharedDocId}/download`)
      .set("Authorization", `Bearer ${portalTokenB}`);
    expect(crossDownload.status).toBe(404);
  });

  it("rejects lawyer tokens on portal and portal tokens on lawyer endpoints", async () => {
    const lawyerOnPortal = await request(app)
      .get("/api/portal/cases")
      .set("Authorization", `Bearer ${signAs(lawyerA)}`);
    expect(lawyerOnPortal.status).toBe(403);

    const portalOnCases = await request(app)
      .get("/api/cases")
      .set("Authorization", `Bearer ${portalTokenA}`);
    expect(portalOnCases.status).toBe(403);

    const portalOnHearings = await request(app)
      .post(`/api/cases/${caseAId}/hearings`)
      .set("Authorization", `Bearer ${portalTokenA}`)
      .send({ hearingDate: "2999-01-01" });
    expect(portalOnHearings.status).toBe(403);
  });
});

describe("invitation lifecycle (real dev DB)", () => {
  it("revokes older unused invitations; only the newest token works", async () => {
    const tokenA = signAs(lawyerA);
    // Fresh unlinked client C under lawyer A.
    const clientC = await prisma.client.create({
      data: { name: `Portal Client C ${RUN_ID}`, email: `portal-c-${RUN_ID}@example.com`, lawyerId: lawyerA.id },
    });
    try {
      const first = await request(app)
        .post(`/api/clients/${clientC.id}/invite`)
        .set("Authorization", `Bearer ${tokenA}`);
      expect(first.status).toBe(201);
      const stored = await prisma.clientInvite.findUnique({
        where: { tokenHash: createHash("sha256").update(first.body.token).digest("hex") },
      });
      expect(stored).toBeTruthy();

      const second = await request(app)
        .post(`/api/clients/${clientC.id}/invite`)
        .set("Authorization", `Bearer ${tokenA}`);
      expect(second.status).toBe(201);

      const revoked = await request(app)
        .post("/api/auth/accept-invite")
        .send({ token: first.body.token, password: "portal-password-1" });
      expect(revoked.status).toBe(400);
      expect(revoked.body.error.code).toBe("INVALID_INVITE");

      const accepted = await request(app)
        .post("/api/auth/accept-invite")
        .send({ token: second.body.token, password: "portal-password-1" });
      expect(accepted.status).toBe(201);
      createdUserIds.push(accepted.body.user.id);

      // Replay of the same token fails generically.
      const replay = await request(app)
        .post("/api/auth/accept-invite")
        .send({ token: second.body.token, password: "portal-password-1" });
      expect(replay.status).toBe(400);
      expect(replay.body.error.code).toBe("INVALID_INVITE");

      // Already-linked client cannot be invited again.
      const again = await request(app)
        .post(`/api/clients/${clientC.id}/invite`)
        .set("Authorization", `Bearer ${tokenA}`);
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe("CLIENT_ALREADY_LINKED");
    } finally {
      await prisma.clientInvite.deleteMany({ where: { clientId: clientC.id } });
      await prisma.client.delete({ where: { id: clientC.id } }).catch(() => {});
    }
  });

  it("rejects expired and tampered tokens with the same generic 400; concurrent acceptance has one winner", async () => {
    const tokenA = signAs(lawyerA);
    const client = await prisma.client.create({
      data: { name: `Portal Client D ${RUN_ID}`, email: `portal-d-${RUN_ID}@example.com`, lawyerId: lawyerA.id },
    });
    try {
      const invite = await request(app)
        .post(`/api/clients/${client.id}/invite`)
        .set("Authorization", `Bearer ${tokenA}`);
      const tampered = await request(app)
        .post("/api/auth/accept-invite")
        .send({ token: `${invite.body.token}x`, password: "portal-password-1" });
      expect(tampered.status).toBe(400);
      expect(tampered.body.error.code).toBe("INVALID_INVITE");

      // Expire the real invite.
      await prisma.clientInvite.updateMany({
        where: { clientId: client.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const expired = await request(app)
        .post("/api/auth/accept-invite")
        .send({ token: invite.body.token, password: "portal-password-1" });
      expect(expired.status).toBe(400);
      expect(expired.body.error.code).toBe("INVALID_INVITE");
      expect(JSON.stringify(expired.body)).toBe(JSON.stringify(tampered.body));

      // Fresh invite; two concurrent accepts -> exactly one 201.
      const invite2 = await request(app)
        .post(`/api/clients/${client.id}/invite`)
        .set("Authorization", `Bearer ${tokenA}`);
      const results = await Promise.all([
        request(app).post("/api/auth/accept-invite").send({ token: invite2.body.token, password: "portal-password-1" }),
        request(app).post("/api/auth/accept-invite").send({ token: invite2.body.token, password: "portal-password-1" }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
      const winner = results.find((r) => r.status === 201);
      createdUserIds.push(winner.body.user.id);
      expect(await prisma.user.count({ where: { email: client.email } })).toBe(1);
    } finally {
      await prisma.clientInvite.deleteMany({ where: { clientId: client.id } });
      await prisma.client.delete({ where: { id: client.id } }).catch(() => {});
    }
  });
});
