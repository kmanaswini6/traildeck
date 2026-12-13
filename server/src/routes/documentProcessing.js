import { Router } from "express";
import { prisma } from "../prisma.js";
import { sendError } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { documentIdParam } from "../documents.js";
import { processDocument } from "../documentProcessor.js";
import { processingRateLimiter } from "../rateLimit.js";

const router = Router({ mergeParams: true });

function parseIds(req, res) {
  const parsedCase = caseIdParam.safeParse(req.params.caseId);
  if (!parsedCase.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.");
    return null;
  }
  const parsedDocument = documentIdParam.safeParse(req.params.documentId);
  if (!parsedDocument.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid document id.");
    return null;
  }
  return { caseId: parsedCase.data, documentId: parsedDocument.data };
}

// POST /api/cases/:caseId/documents/:documentId/process - run extraction.
// The case-scoped document router has already verified case ownership.
router.post(
  "/:documentId/process",
  requireAuth,
  requireRole("LAWYER"),
  processingRateLimiter,
  async (req, res, next) => {
    try {
      const ids = parseIds(req, res);
      if (!ids) return undefined;

      const result = await processDocument(ids.documentId, ids.caseId);

      if (!result.ok) {
        if (result.code === "NOT_FOUND") {
          return sendError(res, 404, "NOT_FOUND", result.message);
        }
        if (result.code === "ALREADY_PROCESSING") {
          return sendError(res, 409, "ALREADY_PROCESSING", result.message);
        }
        // Extraction failures are persisted on the document and returned with
        // the failed status so the UI can render the precise reason.
        return res.status(200).json({
          status: result.status,
          documentId: ids.documentId,
          error: { code: result.code, message: result.message },
        });
      }

      return res.status(200).json({
        status: result.status,
        documentId: ids.documentId,
        message: result.message,
        document: {
          id: result.document.id,
          status: result.document.status,
          processedAt: result.document.processedAt,
        },
      });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/cases/:caseId/documents/:documentId/extraction-status
router.get(
  "/:documentId/extraction-status",
  requireAuth,
  requireRole("LAWYER"),
  async (req, res, next) => {
    try {
      const ids = parseIds(req, res);
      if (!ids) return undefined;

      const document = await prisma.document.findFirst({
        where: { id: ids.documentId, caseId: ids.caseId },
        select: {
          id: true,
          status: true,
          extractedText: true,
          aiSummary: true,
          structured: true,
          error: true,
          processedAt: true,
          failedAt: true,
          failureCount: true,
          originalName: true,
          mimeType: true,
        },
      });

      if (!document) {
        return sendError(res, 404, "NOT_FOUND", "Document not found.");
      }

      return res.status(200).json({ document });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
