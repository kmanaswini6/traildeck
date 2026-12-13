import { Router } from "express";
import { prisma } from "../prisma.js";
import { getStructuredInfoForDocument } from "../extraction/info.js";
import { sendError } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { documentIdParam } from "../documents.js";

const router = Router({ mergeParams: true });

// GET /api/cases/:caseId/documents/:documentId/structured-extraction
// Heuristic, source-grounded structured information for one document.
router.get(
  "/:documentId/structured-extraction",
  requireAuth,
  requireRole("LAWYER"),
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

      const ownedCase = await prisma.case.findFirst({
        where: { id: parsedCase.data, lawyerId: req.userId },
        select: { id: true },
      });
      if (!ownedCase) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }

      const document = await prisma.document.findFirst({
        where: { id: parsedDocument.data, caseId: parsedCase.data },
        select: {
          id: true,
          caseId: true,
          extractedText: true,
          originalName: true,
          status: true,
        },
      });

      if (!document) {
        return sendError(res, 404, "NOT_FOUND", "Document not found.");
      }

      if (!document.extractedText) {
        return sendError(
          res,
          422,
          "NO_EXTRACTED_TEXT",
          "This document has not been processed yet. Run extraction first."
        );
      }

      const result = getStructuredInfoForDocument(document);

      if (!result.success) {
        return sendError(
          res,
          result.error === "NO_EXTRACTED_TEXT" ? 422 : 422,
          result.error,
          result.message
        );
      }

      // Persist the latest heuristic result so case intelligence can aggregate it.
      await prisma.document.update({
        where: { id: document.id },
        data: { structured: result.extraction },
      });

      return res.status(200).json({ extraction: result.extraction });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
