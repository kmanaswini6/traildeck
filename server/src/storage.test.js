import { beforeEach, describe, expect, it } from "vitest";
import { getStorageConfig, StorageNotConfiguredError } from "./storage.js";
import {
  createObjectKey,
  createUploadToken,
  MAX_DOCUMENT_SIZE,
  readUploadToken,
  validateDocumentMetadata,
} from "./documents.js";

process.env.JWT_SECRET = "test-only-fake-secret";
const caseId = "11111111-1111-4111-8111-111111111111";
const configured = {
  NEON_STORAGE_ENDPOINT: "https://storage.example.test",
  NEON_STORAGE_REGION: "test-region-1",
  NEON_STORAGE_BUCKET: "test-bucket",
  NEON_STORAGE_ACCESS_KEY_ID: "test-access-key",
  NEON_STORAGE_SECRET_ACCESS_KEY: "test-secret-key",
};

beforeEach(() => {
  process.env.JWT_SECRET = "test-only-fake-secret";
});

describe("storage configuration", () => {
  it("reads all required values from the environment", () => {
    expect(getStorageConfig(configured)).toEqual({
      endpoint: configured.NEON_STORAGE_ENDPOINT,
      region: configured.NEON_STORAGE_REGION,
      bucket: configured.NEON_STORAGE_BUCKET,
      accessKeyId: configured.NEON_STORAGE_ACCESS_KEY_ID,
      secretAccessKey: configured.NEON_STORAGE_SECRET_ACCESS_KEY,
    });
  });

  it("fails only when used with a clear missing-variable error", () => {
    expect(() => getStorageConfig({ NEON_STORAGE_BUCKET: "bucket" }))
      .toThrow(StorageNotConfiguredError);
    try {
      getStorageConfig({});
    } catch (err) {
      expect(err.code).toBe("STORAGE_NOT_CONFIGURED");
      expect(err.message).toContain("NEON_STORAGE_ENDPOINT");
      expect(err.message).toContain("NEON_STORAGE_SECRET_ACCESS_KEY");
    }
  });
});

describe("document metadata validation", () => {
  it.each([
    ["file.pdf", "application/pdf"],
    ["file.doc", "application/msword"],
    ["file.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["file.jpg", "image/jpeg"],
    ["file.jpeg", "image/jpeg"],
    ["file.png", "image/png"],
  ])("accepts %s with the matching MIME type", (originalName, mimeType) => {
    expect(validateDocumentMetadata({ originalName, mimeType, size: 1024 })).toEqual([]);
  });

  it("rejects files over 10 MB and invalid sizes", () => {
    expect(validateDocumentMetadata({ originalName: "file.pdf", mimeType: "application/pdf", size: MAX_DOCUMENT_SIZE + 1 }))
      .toContainEqual({ field: "size", message: "File size must not exceed 10 MB." });
    expect(validateDocumentMetadata({ originalName: "file.pdf", mimeType: "application/pdf", size: 0 })).not.toEqual([]);
    expect(validateDocumentMetadata({ originalName: "file.pdf", mimeType: "application/pdf", size: 1.5 })).not.toEqual([]);
  });

  it("rejects disallowed extensions, MIME types, and extension mismatches", () => {
    expect(validateDocumentMetadata({ originalName: "file.exe", mimeType: "application/pdf", size: 100 })).not.toEqual([]);
    expect(validateDocumentMetadata({ originalName: "file.pdf", mimeType: "text/plain", size: 100 })).not.toEqual([]);
    expect(validateDocumentMetadata({ originalName: "file.pdf", mimeType: "image/png", size: 100 })).not.toEqual([]);
  });
});

describe("object keys and upload tokens", () => {
  it("uses unique case-scoped keys without user filenames", () => {
    const first = createObjectKey(caseId);
    const second = createObjectKey(caseId);
    expect(first).toMatch(new RegExp(`^cases/${caseId}/`));
    expect(second).not.toBe(first);
    expect(first).not.toContain("file.pdf");
  });

  it("round-trips a valid token and rejects tampering or another case", () => {
    const objectKey = createObjectKey(caseId);
    const token = createUploadToken({
      caseId,
      objectKey,
      originalName: "file.pdf",
      mimeType: "application/pdf",
      size: 100,
    });
    expect(readUploadToken(token, caseId).objectKey).toBe(objectKey);
    expect(readUploadToken(token, "22222222-2222-4222-8222-222222222222")).toBeNull();
    expect(readUploadToken(`${token}tampered`, caseId)).toBeNull();
  });
});
