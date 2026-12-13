import { Router } from "express";
import { prisma } from "../prisma.js";
import { sendError } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";

const router = Router({ mergeParams: true });

function asText(value) {
  if (typeof value === "string") return value.trim();
  return "";
}

function pushUnique(list, item, keyBuilder) {
  const key = keyBuilder(item);
  if (!list.some((existing) => keyBuilder(existing) === key)) list.push(item);
}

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

      const importantDates = [];
      const keyFacts = [];
      const timeline = [];
      const counts = { PENDING: 0, PROCESSING: 0, COMPLETED: 0, FAILED: 0 };

      for (const doc of documents) {
        counts[doc.status] = (counts[doc.status] || 0) + 1;

        const docDates = [];
        const docFacts = [];

        // Heuristic extraction: values are literally quoted from the document.
        const fields =
          doc.structured && Array.isArray(doc.structured.extractedFields)
            ? doc.structured.extractedFields
            : [];

        for (const field of fields) {
          if (!field || !field.fieldName || !field.value) continue;
          const origin = "document";
          if (field.fieldName === "importantDates" || field.fieldName === "documentDate") {
            const date = asText(field.value);
            if (date) {
              const item = {
                date,
                origin,
                documentId: doc.id,
                documentName: doc.originalName,
                sourceExcerpt: field.sourceExcerpt || null,
                confidence: typeof field.confidence === "number" ? field.confidence : null,
                needsReview: false,
              };
              pushUnique(importantDates, item, (entry) => `${entry.documentId}:${entry.date.toLowerCase()}`);
              if (!docDates.some((entry) => entry.date === date)) docDates.push({ date, origin });
            }
          } else {
            docFacts.push({
              fact: `${field.fieldName}: ${field.value}`,
              origin,
              documentId: doc.id,
              documentName: doc.originalName,
              sourceExcerpt: field.sourceExcerpt || null,
              confidence: typeof field.confidence === "number" ? field.confidence : null,
            });
          }
        }

        // AI summary: interpretation, never presented as a quoted fact.
        const summary = doc.aiSummary && typeof doc.aiSummary === "object" ? doc.aiSummary : null;
        if (summary) {
          const facts = Array.isArray(summary.importantFacts) ? summary.importantFacts : [];
          for (const fact of facts) {
            const text = asText(fact);
            if (!text) continue;
            const item = {
              fact: text,
              origin: "ai",
              documentId: doc.id,
              documentName: doc.originalName,
              sourceExcerpt: null,
              confidence: null,
            };
            pushUnique(keyFacts, item, (entry) => `${entry.documentId}:${entry.fact.toLowerCase()}`);
            if (!docFacts.some((entry) => entry.fact === text)) {
              docFacts.push({ fact: text, origin: "ai" });
            }
          }
          const dates = Array.isArray(summary.importantDates) ? summary.importantDates : [];
          for (const date of dates) {
            const text = asText(date);
            if (!text) continue;
            const item = {
              date: text,
              origin: "ai",
              documentId: doc.id,
              documentName: doc.originalName,
              sourceExcerpt: null,
              confidence: null,
              needsReview: true,
            };
            pushUnique(importantDates, item, (entry) => `${entry.documentId}:${entry.date.toLowerCase()}`);
            if (!docDates.some((entry) => entry.date === text)) docDates.push({ date: text, origin: "ai" });
          }
        }

        for (const fact of docFacts) {
          if (fact.origin !== "document") continue;
          pushUnique(keyFacts, fact, (entry) => `${entry.documentId}:${entry.fact.toLowerCase()}`);
        }

        if (doc.status === "COMPLETED" || docDates.length > 0 || docFacts.length > 0) {
          timeline.push({
            documentId: doc.id,
            documentName: doc.originalName,
            status: doc.status,
            processedAt: doc.processedAt,
            dates: docDates,
            facts: docFacts.slice(0, 10),
          });
        }
      }

      timeline.sort((a, b) => {
        const aTime = a.processedAt ? new Date(a.processedAt).getTime() : 0;
        const bTime = b.processedAt ? new Date(b.processedAt).getTime() : 0;
        return aTime - bTime;
      });

      // Conflict flags: the same date appearing in more than one document, or a
      // document holding two different values for the same structured field.
      const conflictFlags = [];
      const dateSources = new Map();
      for (const entry of importantDates) {
        const key = entry.date.toLowerCase().replace(/\s+/g, " ").trim();
        if (!dateSources.has(key)) dateSources.set(key, new Set());
        dateSources.get(key).add(entry.documentId);
      }
      for (const [date, sources] of dateSources) {
        if (sources.size > 1) {
          conflictFlags.push({
            type: "DATE_IN_MULTIPLE_DOCUMENTS",
            date,
            documentIds: [...sources],
            description: "This date appears in more than one document. Confirm it is intentional.",
            needsReview: true,
          });
        }
      }

      const valueByField = new Map();
      for (const doc of documents) {
        const fields = Array.isArray(doc.structured?.extractedFields)
          ? doc.structured.extractedFields
          : [];
        for (const field of fields) {
          if (!field?.fieldName || !field?.value) continue;
          if (["importantDates", "documentDate", "keyEvents", "importantClauses"].includes(field.fieldName)) continue;
          const key = field.fieldName;
          if (!valueByField.has(key)) valueByField.set(key, new Map());
          const values = valueByField.get(key);
          if (!values.has(field.value)) values.set(field.value, new Set());
          values.get(field.value).add(doc.id);
        }
      }
      for (const [fieldName, values] of valueByField) {
        if (values.size > 1) {
          conflictFlags.push({
            type: "MULTIPLE_VALUES",
            fieldName,
            values: [...values.keys()],
            documentIds: [...new Set([...values.values()].flatMap((set) => [...set]))],
            description: `Different ${fieldName} values were detected across documents. Review before relying on them.`,
            needsReview: true,
          });
        }
      }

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
