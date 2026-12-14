import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { getJwtSecret } from "./auth.js";

export const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;
export const DOCUMENT_SELECT = {
  id: true,
  originalName: true,
  mimeType: true,
  size: true,
  caseId: true,
  status: true,
  processedAt: true,
  failedAt: true,
  failureCount: true,
  error: true,
  indexStatus: true,
  indexedAt: true,
  sharedWithClient: true,
  createdAt: true,
  updatedAt: true,
};

const MIME_BY_EXTENSION = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

export function validateDocumentMetadata(input = {}) {
  const details = [];
  const originalName = typeof input.originalName === "string" ? input.originalName.trim() : "";
  const mimeType = input.mimeType;
  const extension = originalName.toLowerCase().split(".").pop();

  if (!originalName) details.push({ field: "originalName", message: "Filename is required." });
  else if (originalName.length > 255) details.push({ field: "originalName", message: "Filename must be 255 characters or fewer." });
  if (!MIME_BY_EXTENSION[extension]) {
    details.push({ field: "originalName", message: "Allowed extensions: PDF, DOC, DOCX, TXT, JPG, JPEG, PNG." });
  }
  if (!Object.values(MIME_BY_EXTENSION).includes(mimeType)) {
    details.push({ field: "mimeType", message: "File type is not allowed." });
  } else if (MIME_BY_EXTENSION[extension] && MIME_BY_EXTENSION[extension] !== mimeType) {
    details.push({ field: "mimeType", message: "MIME type does not match the file extension." });
  }
  if (!Number.isInteger(input.size) || input.size <= 0) {
    details.push({ field: "size", message: "File size must be a positive integer." });
  } else if (input.size > MAX_DOCUMENT_SIZE) {
    details.push({ field: "size", message: "File size must not exceed 10 MB." });
  }
  return details;
}

export function createObjectKey(caseId) {
  return `cases/${caseId}/${randomUUID()}`;
}

export function createUploadToken({ caseId, objectKey, originalName, mimeType, size }) {
  return jwt.sign(
    { type: "document-upload", caseId, objectKey, originalName, mimeType, size },
    getJwtSecret(),
    { algorithm: "HS256", expiresIn: "10m" }
  );
}

export function readUploadToken(token, caseId) {
  try {
    const payload = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });
    if (
      payload.type !== "document-upload" ||
      payload.caseId !== caseId ||
      typeof payload.objectKey !== "string" ||
      !payload.objectKey.startsWith(`cases/${caseId}/`)
    ) {
      return null;
    }
    if (validateDocumentMetadata(payload).length > 0) return null;
    return payload;
  } catch {
    return null;
  }
}

export const documentIdParam = z.string().uuid();
export const completeUploadSchema = z.object({ uploadToken: z.string().min(1) });
