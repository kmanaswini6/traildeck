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

async function requireOwnedCase(caseId, lawyerId) {
  return prisma.case.findFirst({
    where: { id: caseId, lawyerId },
    select: { id: true },
  });
}

// GET /api/cases/:caseId/documents/:documentId/intelligence
router.get(
  "/:documentId/intelligence",
  requireAuth,
  requireRole("LAWYER"),
  async (req, res, next) => {
    try {
      const ids = parseIds(req, res);
      if (!ids) return undefined;

      const ownedCase = await requireOwnedCase(ids.caseId, req.userId);
      if (!ownedCase) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }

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
          indexStatus: true,
          indexedAt: true,
          indexError: true,
          sharedWithClient: true,
          originalName: true,
          caseId: true,
        },
      });

      if (!document) {
        return sendError(res, 404, "NOT_FOUND", "Document not found.");
      }

      return res.status(200).json({
        documentId: document.id,
        originalName: document.originalName,
        caseId: document.caseId,
        status: document.status,
        processingStatus: {
          failureCount: document.failureCount,
          failedAt: document.failedAt,
          lastProcessed: document.processedAt,
        },
        extractedText:
          typeof document.extractedText === "string" ? document.extractedText : null,
        structured: document.structured || null,
        aiSummary: document.aiSummary || null,
        aiSummaryOrigin: document.aiSummary ? "ai" : null,
        structuredOrigin: document.structured ? "document" : null,
        error: document.error || null,
        indexStatus: document.indexStatus,
        indexedAt: document.indexedAt,
        indexError: document.indexError,
        sharedWithClient: document.sharedWithClient,
      });
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/cases/:caseId/documents/:documentId/intelligence/retry
router.post(
  "/:documentId/intelligence/retry",
  requireAuth,
  requireRole("LAWYER"),
  processingRateLimiter,
  async (req, res, next) => {
    try {
      const ids = parseIds(req, res);
      if (!ids) return undefined;

      const ownedCase = await requireOwnedCase(ids.caseId, req.userId);
      if (!ownedCase) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }

      const document = await prisma.document.findFirst({
        where: { id: ids.documentId, caseId: ids.caseId },
        select: { id: true, status: true, error: true, failureCount: true },
      });

      if (!document) {
        return sendError(res, 404, "NOT_FOUND", "Document not found.");
      }

      // PROCESSING is retryable only as stale-job recovery: the processor
      // refuses with ALREADY_PROCESSING while a heartbeat is fresh, and
      // atomically reclaims the job once the heartbeat has gone silent.
      if (
        document.status !== "FAILED" &&
        document.status !== "PENDING" &&
        document.status !== "PROCESSING"
      ) {
        return sendError(
          res,
          409,
          "INVALID_STATE",
          "Only pending, failed, or interrupted documents can be retried."
        );
      }

      const result = await processDocument(ids.documentId, ids.caseId);

      if (!result.ok) {
        if (result.code === "NOT_FOUND") {
          return sendError(res, 404, "NOT_FOUND", result.message);
        }
        if (result.code === "ALREADY_PROCESSING") {
          return sendError(res, 409, "ALREADY_PROCESSING", result.message);
        }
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
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
