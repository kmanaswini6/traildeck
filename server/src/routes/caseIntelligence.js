import { Router } from "express";
import { prisma } from "../prisma.js";
import { sendError } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { aggregateCaseIntelligence } from "../caseIntelligence.js";

const router = Router({ mergeParams: true });

// GET /api/cases/:caseId/intelligence
// Aggregates per-document extraction, heuristic structured fields, and AI
// summaries. Every entry names its source document. AI-derived content is
// tagged `origin: "ai"`; quoted document content is `origin: "document"`.
router.get(
  "/",
  requireAuth,
  requireRole("LAWYER"),
  async (req, res, next) => {
    try {
      const parsedCase = caseIdParam.safeParse(req.params.caseId);
      if (!parsedCase.success) {
        return sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.");
      }

      const caseRecord = await prisma.case.findFirst({
        where: { id: parsedCase.data, lawyerId: req.userId },
        select: { id: true, title: true, status: true, clientId: true },
      });

      if (!caseRecord) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }

      const documents = await prisma.document.findMany({
        where: { caseId: caseRecord.id },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          status: true,
          originalName: true,
          aiSummary: true,
          structured: true,
          error: true,
          processedAt: true,
          failedAt: true,
          failureCount: true,
        },
      });

      const { importantDates, keyFacts, timeline, conflictFlags, counts } =
        aggregateCaseIntelligence(documents);

      return res.status(200).json({
        caseId: caseRecord.id,
        caseTitle: caseRecord.title,
        caseStatus: caseRecord.status,
        totalDocuments: documents.length,
        processedDocuments: counts.COMPLETED || 0,
        failedDocuments: counts.FAILED || 0,
        processingDocuments: counts.PROCESSING || 0,
        pendingDocuments: counts.PENDING || 0,
        counts,
        documents: documents.map((doc) => ({
          documentId: doc.id,
          documentName: doc.originalName,
          status: doc.status,
          hasExtractedText: Boolean(doc.structured) || doc.status === "COMPLETED",
          hasAiSummary: Boolean(doc.aiSummary),
          hasStructured: Boolean(doc.structured),
          error: doc.error || null,
          processedAt: doc.processedAt,
          failedAt: doc.failedAt,
          failureCount: doc.failureCount,
        })),
        timeline,
        importantDates,
        keyFacts: keyFacts.slice(0, 40),
        conflictFlags,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
