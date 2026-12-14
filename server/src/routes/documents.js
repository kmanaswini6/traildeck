import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { storageWriteRateLimiter } from "../rateLimit.js";
import { requireAuth, requireRole } from "../auth.js";
import { audit } from "../audit.js";
import { caseIdParam } from "../cases.js";
import {
  completeUploadSchema,
  createObjectKey,
  createUploadToken,
  DOCUMENT_SELECT,
  documentIdParam,
  readUploadToken,
  validateDocumentMetadata,
} from "../documents.js";
import {
  assertObjectUploaded,
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  deleteStorageObject,
  STORAGE_URL_EXPIRY_SECONDS,
} from "../storage.js";

const router = Router({ mergeParams: true });
router.use(requireAuth, requireRole("LAWYER"));

async function requireOwnedCase(req, res, next) {
  const parsed = caseIdParam.safeParse(req.params.caseId);
  if (!parsed.success) {
    return sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.", validationDetails(parsed.error));
  }
  try {
    const ownedCase = await prisma.case.findFirst({
      where: { id: parsed.data, lawyerId: req.userId },
      select: { id: true },
    });
    if (!ownedCase) return sendError(res, 404, "NOT_FOUND", "Case not found.");
    req.caseId = parsed.data;
    return next();
  } catch (err) {
    return next(err);
  }
}

router.use(requireOwnedCase);

router.post("/upload-url", storageWriteRateLimiter, async (req, res, next) => {
  try {
    const details = validateDocumentMetadata(req.body);
    if (details.length > 0) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid document metadata.", details);
    }
    const metadata = {
      originalName: req.body.originalName.trim(),
      mimeType: req.body.mimeType,
      size: req.body.size,
    };
    const objectKey = createObjectKey(req.caseId);
    const uploadToken = createUploadToken({ caseId: req.caseId, objectKey, ...metadata });
    const uploadUrl = await createPresignedUploadUrl({ objectKey, ...metadata });
    return res.status(200).json({
      uploadUrl,
      uploadToken,
      expiresIn: STORAGE_URL_EXPIRY_SECONDS,
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/complete", storageWriteRateLimiter, async (req, res, next) => {
  let upload = null;
  try {
    const parsed = completeUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }
    upload = readUploadToken(parsed.data.uploadToken, req.caseId);
    if (!upload) {
      return sendError(res, 400, "INVALID_UPLOAD_TOKEN", "Upload token is invalid or expired.");
    }
    await assertObjectUploaded(upload);

    try {
      const document = await prisma.document.create({
        data: {
          originalName: upload.originalName,
          objectKey: upload.objectKey,
          mimeType: upload.mimeType,
          size: upload.size,
          caseId: req.caseId,
        },
        select: DOCUMENT_SELECT,
      });
      await audit(req, { action: "DOCUMENT_UPLOADED", resourceType: "Document", resourceId: document.id });
      return res.status(201).json({ document });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        return sendError(res, 409, "DOCUMENT_EXISTS", "Document was already registered.");
      }
      throw err;
    }
  } catch (err) {
    if (err?.code === "UPLOAD_NOT_FOUND" || err?.code === "UPLOAD_MISMATCH") {
      // A mismatched object was uploaded with a valid signed URL but can never
      // be attached to a document. Delete it best-effort so a rejected upload
      // does not linger in storage forever.
      if (err.code === "UPLOAD_MISMATCH" && upload?.objectKey) {
        try {
          await deleteStorageObject(upload.objectKey);
        } catch {
          // Cleanup is best-effort; the client still receives the rejection.
        }
      }
      return sendError(res, 400, err.code, err.message);
    }
    return next(err);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const documents = await prisma.document.findMany({
      where: { caseId: req.caseId },
      orderBy: { createdAt: "desc" },
      select: DOCUMENT_SELECT,
    });
    return res.status(200).json({ data: documents });
  } catch (err) {
    return next(err);
  }
});

router.get("/:documentId/download", async (req, res, next) => {
  try {
    const parsed = documentIdParam.safeParse(req.params.documentId);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid document id.", validationDetails(parsed.error));
    }
    const document = await prisma.document.findFirst({
      where: { id: parsed.data, caseId: req.caseId },
      select: { objectKey: true, originalName: true, mimeType: true },
    });
    if (!document) return sendError(res, 404, "NOT_FOUND", "Document not found.");
    const downloadUrl = await createPresignedDownloadUrl(document);
    await audit(req, { action: "DOCUMENT_DOWNLOADED", resourceType: "Document", resourceId: document.id ?? parsed.data });
    return res.status(200).json({ downloadUrl, expiresIn: STORAGE_URL_EXPIRY_SECONDS });
  } catch (err) {
    return next(err);
  }
});

const sharingSchema = z.object({ sharedWithClient: z.boolean() });

// PATCH /api/cases/:caseId/documents/:documentId/sharing
// Case ownership is already enforced by requireOwnedCase above. Only the
// boolean flag is returned — never storage keys or internal metadata.
router.patch("/:documentId/sharing", async (req, res, next) => {
  try {
    const parsedId = documentIdParam.safeParse(req.params.documentId);
    if (!parsedId.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid document id.", validationDetails(parsedId.error));
    }
    const parsed = sharingSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }

    const document = await prisma.document.findFirst({
      where: { id: parsedId.data, caseId: req.caseId },
      select: { id: true },
    });
    if (!document) return sendError(res, 404, "NOT_FOUND", "Document not found.");

    const updated = await prisma.document.update({
      where: { id: document.id },
      data: { sharedWithClient: parsed.data.sharedWithClient },
      select: { id: true, sharedWithClient: true },
    });
    await audit(req, {
      action: updated.sharedWithClient ? "DOCUMENT_SHARING_ENABLED" : "DOCUMENT_SHARING_REVOKED",
      resourceType: "Document",
      resourceId: updated.id,
    });
    return res.status(200).json({
      documentId: updated.id,
      sharedWithClient: updated.sharedWithClient,
    });
  } catch (err) {
    return next(err);
  }
});

router.delete("/:documentId", async (req, res, next) => {
  try {
    const parsed = documentIdParam.safeParse(req.params.documentId);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid document id.", validationDetails(parsed.error));
    }
    const document = await prisma.document.findFirst({
      where: { id: parsed.data, caseId: req.caseId },
      select: { id: true, objectKey: true },
    });
    if (!document) return sendError(res, 404, "NOT_FOUND", "Document not found.");

    // If storage deletion fails, metadata is preserved for a safe retry.
    await deleteStorageObject(document.objectKey);
    await prisma.document.delete({ where: { id: document.id } });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

export default router;
