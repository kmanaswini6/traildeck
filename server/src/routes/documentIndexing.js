import { Router } from "express";
import { prisma } from "../prisma.js";
import { sendError } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { documentIdParam } from "../documents.js";
import { processingRateLimiter } from "../rateLimit.js";
import { EmbeddingError } from "../ai/embeddings.js";
import { IndexingError, indexDocument, isEmbeddingConfigured } from "../indexing.js";

const router = Router({ mergeParams: true });

// POST /api/cases/:caseId/documents/:documentId/index
// (Re-)indexes a processed document's extracted text into DocumentChunk
// embeddings. Ownership is verified here explicitly (case must belong to
// the lawyer; document must belong to the case) — cross-lawyer and
// cross-case identifiers always produce the same 404.
router.post(
  "/:documentId/index",
  requireAuth,
  requireRole("LAWYER"),
  processingRateLimiter,
  async (req, res, next) => {
    try {
      const parsedCase = caseIdParam.safeParse(req.params.caseId);
      if (!parsedCase.success) {
        return sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.");
      }
      const parsedDocument = documentIdParam.safeParse(req.params.documentId);
      if (!parsedDocument.success) {
        return sendError(res, 400, "VALIDATION_ERROR", "Invalid document id.");
      }
      const caseId = parsedCase.data;
      const documentId = parsedDocument.data;

      const ownedCase = await prisma.case.findFirst({
        where: { id: caseId, lawyerId: req.userId },
        select: { id: true },
      });
      if (!ownedCase) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }

      const document = await prisma.document.findFirst({
        where: { id: documentId, caseId },
        select: { id: true, status: true },
      });
      if (!document) {
        return sendError(res, 404, "NOT_FOUND", "Document not found.");
      }

      if (document.status !== "COMPLETED") {
        return sendError(
          res,
          409,
          "DOCUMENT_NOT_PROCESSED",
          "Process the document before indexing it."
        );
      }

      if (!isEmbeddingConfigured()) {
        return sendError(
          res,
          503,
          "EMBEDDING_NOT_CONFIGURED",
          "Embeddings are not configured on the server."
        );
      }

      const result = await indexDocument(documentId);
      return res.status(200).json({
        documentId,
        indexStatus: "INDEXED",
        chunkCount: result.chunkCount,
        indexedAt: result.indexedAt,
      });
    } catch (err) {
      if (err instanceof IndexingError || err instanceof EmbeddingError) {
        return sendError(res, err.httpStatus ?? 500, err.code, err.message);
      }
      return next(err);
    }
  }
);

export default router;
