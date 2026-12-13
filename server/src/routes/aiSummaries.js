import { Router } from "express";
import { startSummaryProcessing, getSummary } from "../ai/summaries.js";
import { sendError } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { documentIdParam } from "../documents.js";
import { aiRateLimiter } from "../rateLimit.js";

const router = Router({ mergeParams: true });

function mapErrorStatus(code) {
  switch (code) {
    case "NOT_FOUND":
      return 404;
    case "NOT_PROCESSED":
      return 409;
    case "NOT_CONFIGURED":
      return 503;
    case "AI_TIMEOUT":
      return 504;
    case "MALFORMED_RESPONSE":
    case "SCHEMA_VALIDATION":
    case "EMPTY_SUMMARY":
    case "EMPTY_RESPONSE":
    case "AI_ERROR":
      return 502;
    default:
      return 500;
  }
}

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

// POST /api/cases/:caseId/documents/:documentId/summaries
router.post(
  "/:documentId/summaries",
  requireAuth,
  requireRole("LAWYER"),
  aiRateLimiter,
  async (req, res, next) => {
    try {
      const ids = parseIds(req, res);
      if (!ids) return undefined;

      const result = await startSummaryProcessing(
        ids.documentId,
        req.userId,
        ids.caseId
      );

      if (!result.success) {
        return sendError(
          res,
          mapErrorStatus(result.error),
          result.error,
          result.message
        );
      }

      return res.status(200).json({ summary: result.data });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/cases/:caseId/documents/:documentId/summaries
router.get(
  "/:documentId/summaries",
  requireAuth,
  requireRole("LAWYER"),
  async (req, res, next) => {
    try {
      const ids = parseIds(req, res);
      if (!ids) return undefined;

      const result = await getSummary(ids.documentId, req.userId, ids.caseId);

      if (!result.success) {
        return sendError(
          res,
          mapErrorStatus(result.error),
          result.error,
          result.message
        );
      }

      return res.status(200).json({
        status: result.status,
        summary: result.data,
        processedAt: result.processedAt,
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
