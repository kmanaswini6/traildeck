import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../app.js";
import {
  disconnectRealDb,
  getLawyerFixtures,
  prisma,
  RUN_ID,
  signAs,
} from "../test-support/realDb.js";
import { deleteStorageObject, getStorageConfig } from "../storage.js";

// NOT RUN without explicit approval. Requires the Document migration, a real
// private storage bucket, and development database/storage writes. Uses a tiny
// valid PNG and cleans up only the records it creates.
let token;
let tokenB;
let clientId;
let caseId;
let documentId;
let downloadUrl;
let uploadObjectKey;
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

beforeAll(async () => {
  getStorageConfig();
  const { lawyerA, lawyerB } = await getLawyerFixtures();
  token = signAs(lawyerA);
  tokenB = signAs(lawyerB);

  const client = await request(app)
    .post("/api/clients")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: `Storage Integration Client ${RUN_ID}` });
  expect(client.status).toBe(201);
  clientId = client.body.client.id;

  const caseResponse = await request(app)
    .post("/api/cases")
    .set("Authorization", `Bearer ${token}`)
    .send({
      title: `Storage Integration Case ${RUN_ID}`,
      caseNumber: `STORAGE-${RUN_ID}`,
      clientId,
    });
  expect(caseResponse.status).toBe(201);
  caseId = caseResponse.body.case.id;
});

afterAll(async () => {
  try {
    if (uploadObjectKey) {
      try {
        await deleteStorageObject(uploadObjectKey);
      } catch (err) {
        console.error("Storage cleanup failed for", uploadObjectKey, err.name);
      }
    }
    if (documentId) {
      await prisma.document.deleteMany({ where: { id: documentId } });
    }
    if (caseId) {
      await prisma.case.deleteMany({ where: { id: caseId } });
    }
    if (clientId) {
      await prisma.client.deleteMany({ where: { id: clientId } });
    }
  } finally {
    await disconnectRealDb();
  }
});

describe("real private storage upload and download", () => {
  it("rejects unauthenticated and cross-lawyer document access", async () => {
    const unauthenticated = await request(app).get(`/api/cases/${caseId}/documents`);
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.body.error.code).toBe("UNAUTHENTICATED");

    const crossLawyerList = await request(app)
      .get(`/api/cases/${caseId}/documents`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(crossLawyerList.status).toBe(404);
    expect(crossLawyerList.body.error.code).toBe("NOT_FOUND");

    const crossLawyerUpload = await request(app)
      .post(`/api/cases/${caseId}/documents/upload-url`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ originalName: "cross-lawyer.png", mimeType: "image/png", size: 68 });
    expect(crossLawyerUpload.status).toBe(404);
  });

  it("rejects disallowed metadata before signing an upload", async () => {
    const badExtension = await request(app)
      .post(`/api/cases/${caseId}/documents/upload-url`)
      .set("Authorization", `Bearer ${token}`)
      .send({ originalName: "malware.exe", mimeType: "application/pdf", size: 100 });
    expect(badExtension.status).toBe(400);
    expect(badExtension.body.error.code).toBe("VALIDATION_ERROR");

    const tooLarge = await request(app)
      .post(`/api/cases/${caseId}/documents/upload-url`)
      .set("Authorization", `Bearer ${token}`)
      .send({ originalName: "too-large.pdf", mimeType: "application/pdf", size: 10 * 1024 * 1024 + 1 });
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("uploads directly, registers metadata, downloads, and deletes the object", async () => {
    const upload = await request(app)
      .post(`/api/cases/${caseId}/documents/upload-url`)
      .set("Authorization", `Bearer ${token}`)
      .send({ originalName: "integration-pixel.png", mimeType: "image/png", size: png.length });
    expect(upload.status).toBe(200);
    uploadObjectKey = JSON.parse(
      Buffer.from(upload.body.uploadToken.split(".")[1], "base64url").toString("utf8")
    ).objectKey;

    const put = await fetch(upload.body.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "image/png" },
      body: png,
    });
    expect(put.ok).toBe(true);

    const complete = await request(app)
      .post(`/api/cases/${caseId}/documents/complete`)
      .set("Authorization", `Bearer ${token}`)
      .send({ uploadToken: upload.body.uploadToken });
    expect(complete.status).toBe(201);
    expect(complete.body.document.originalName).toBe("integration-pixel.png");
    expect(complete.body.document.size).toBe(png.length);
    documentId = complete.body.document.id;

    const list = await request(app)
      .get(`/api/cases/${caseId}/documents`)
      .set("Authorization", `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.data.some((document) => document.id === documentId)).toBe(true);

    const download = await request(app)
      .get(`/api/cases/${caseId}/documents/${documentId}/download`)
      .set("Authorization", `Bearer ${token}`);
    expect(download.status).toBe(200);
    downloadUrl = download.body.downloadUrl;

    const object = await fetch(downloadUrl);
    expect(object.status).toBe(200);
    expect(Buffer.from(await object.arrayBuffer()).equals(png)).toBe(true);

    const blockedCaseDelete = await request(app)
      .delete(`/api/cases/${caseId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(blockedCaseDelete.status).toBe(409);
    expect(blockedCaseDelete.body.error.code).toBe("CASE_HAS_DOCUMENTS");

    expect((await request(app)
      .delete(`/api/cases/${caseId}/documents/${documentId}`)
      .set("Authorization", `Bearer ${token}`)).status).toBe(204);
    expect((await request(app).delete(`/api/cases/${caseId}`).set("Authorization", `Bearer ${token}`)).status).toBe(204);
    expect((await request(app).delete(`/api/clients/${clientId}`).set("Authorization", `Bearer ${token}`)).status).toBe(204);
  });
});
