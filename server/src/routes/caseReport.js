import { Router } from "express";
import { prisma } from "../prisma.js";
import { sendError } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { aggregateCaseIntelligence } from "../caseIntelligence.js";
import { buildCaseTimeline } from "../caseTimeline.js";
import { computeMissingDocuments } from "../missingDocuments.js";

const router = Router({ mergeParams: true });

// GET /api/cases/:caseId/report
// Comprehensive printable case report assembled from persisted data only.
// Provenance is explicit per section: user-entered (case/client/hearings/
// chat), extracted from documents (Phase 3, labelled for verification), or
// AI-generated (summaries/chat answers). Nothing is invented: absent data
// is reported as absent. No lawyerId or internal technical fields are
// exposed; document/hearing ids are included only as navigation targets
// for the interactive preview and are not rendered in print.
router.get(
  "/report",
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
        select: {
          id: true,
          title: true,
          caseNumber: true,
          court: true,
          type: true,
          opposingParty: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          client: { select: { id: true, name: true, email: true, phone: true } },
        },
      });
      if (!caseRecord) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }

      const [documents, hearings, dismissals, chatMessages] = await Promise.all([
        prisma.document.findMany({
          where: { caseId: caseRecord.id },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            originalName: true,
            mimeType: true,
            size: true,
            status: true,
            indexStatus: true,
            createdAt: true,
            processedAt: true,
            failedAt: true,
            error: true,
            aiSummary: true,
            structured: true,
          },
        }),
        prisma.hearing.findMany({
          where: { caseId: caseRecord.id, lawyerId: req.userId },
          orderBy: { hearingDate: "asc" },
          select: {
            id: true,
            hearingDate: true,
            court: true,
            purpose: true,
            status: true,
            notes: true,
          },
        }),
        prisma.missingDocumentDismissal.findMany({
          where: { caseId: caseRecord.id, lawyerId: req.userId },
          select: { category: true },
        }),
        prisma.chatMessage.findMany({
          where: { caseId: caseRecord.id, lawyerId: req.userId },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, role: true, content: true, createdAt: true },
        }),
      ]);

      const { importantDates } = aggregateCaseIntelligence(documents);
      const timeline = buildCaseTimeline({ caseRecord, documents, hearings });
      const missingDocuments = computeMissingDocuments(
        caseRecord,
        documents,
        dismissals.map((d) => d.category)
      );

      const now = Date.now();
      return res.status(200).json({
        generatedAt: new Date().toISOString(),
        case: {
          id: caseRecord.id,
          title: caseRecord.title,
          caseNumber: caseRecord.caseNumber,
          court: caseRecord.court,
          type: caseRecord.type,
          opposingParty: caseRecord.opposingParty,
          status: caseRecord.status,
          createdAt: caseRecord.createdAt,
          updatedAt: caseRecord.updatedAt,
        },
        client: caseRecord.client
          ? {
              id: caseRecord.client.id,
              name: caseRecord.client.name,
              email: caseRecord.client.email,
              phone: caseRecord.client.phone,
            }
          : null,
        importantDates: importantDates.map((entry) => ({
          date: entry.date,
          origin: entry.origin,
          documentName: entry.documentName,
          sourceExcerpt: entry.sourceExcerpt,
          needsReview: entry.needsReview,
        })),
        documents: documents.map((doc) => ({
          id: doc.id,
          originalName: doc.originalName,
          mimeType: doc.mimeType,
          size: doc.size,
          status: doc.status,
          indexStatus: doc.indexStatus,
          createdAt: doc.createdAt,
          processedAt: doc.processedAt,
          // Only the safe persisted error code is surfaced, never raw text.
          errorCode: doc.error?.code ?? null,
          summary:
            doc.aiSummary && typeof doc.aiSummary === "object"
              ? {
                  shortSummary: doc.aiSummary.shortSummary ?? null,
                  detailedSummary: doc.aiSummary.detailedSummary ?? null,
                  importantFacts: Array.isArray(doc.aiSummary.importantFacts)
                    ? doc.aiSummary.importantFacts
                    : [],
                  importantDates: Array.isArray(doc.aiSummary.importantDates)
                    ? doc.aiSummary.importantDates
                    : [],
                }
              : null,
          extractedFields: Array.isArray(doc.structured?.extractedFields)
            ? doc.structured.extractedFields.map((field) => ({
                fieldName: field.fieldName,
                value: field.value,
                confidence: field.confidence ?? null,
                sourceExcerpt: field.sourceExcerpt ?? null,
              }))
            : [],
        })),
        hearings: hearings.map((hearing) => ({
          id: hearing.id,
          hearingDate: hearing.hearingDate,
          court: hearing.court,
          purpose: hearing.purpose,
          status: hearing.status,
          notes: hearing.notes,
          upcoming: hearing.hearingDate.getTime() >= now,
        })),
        timeline,
        missingDocuments,
        // Chronological; same-millisecond pairs keep USER before ASSISTANT.
        aiActivity: [...chatMessages]
          .sort(
            (a, b) =>
              new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
              (a.role === b.role ? 0 : a.role === "USER" ? -1 : 1)
          )
          .map((message) => ({
          id: message.id,
          role: message.role,
          content: String(message.content ?? "").slice(0, 2000),
          createdAt: message.createdAt,
        })),
        counts: {
          documents: documents.length,
          indexedDocuments: documents.filter((d) => d.indexStatus === "INDEXED").length,
          hearings: hearings.length,
          upcomingHearings: hearings.filter((h) => h.hearingDate.getTime() >= now).length,
        },
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
