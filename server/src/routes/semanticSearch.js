import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { searchRateLimiter } from "../rateLimit.js";
import { EmbeddingError, toVectorLiteral } from "../ai/embeddings.js";
import { embedQuestion, semanticSearchMaxDistance } from "../ai/rag.js";

const router = Router();

// GET /api/documents/semantic-search?q=&page=&limit=
// Vector similarity over the authenticated lawyer's own INDEXED documents
// across all of their cases. Cross-case search only — grounded Q&A stays
// case-scoped (see routes/caseQuestions.js). The query text is never logged.
const querySchema = z.object({
  q: z.string().trim().min(3).max(500),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

router.get(
  "/semantic-search",
  requireAuth,
  requireRole("LAWYER"),
  searchRateLimiter,
  async (req, res, next) => {
    try {
      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) {
        return sendError(
          res,
          400,
          "VALIDATION_ERROR",
          "Invalid semantic search parameters.",
          validationDetails(parsed.error)
        );
      }
      const { q, page, limit } = parsed.data;
      const maxDistance = semanticSearchMaxDistance();

      const queryVector = await embedQuestion(q);
      const literal = toVectorLiteral(queryVector);
      const offset = (page - 1) * limit;

      const countRows = await prisma.$queryRaw`
        SELECT count(*)::bigint AS count
        FROM "DocumentChunk" c
        JOIN "Document" d ON d."id" = c."documentId"
        WHERE c."lawyerId" = ${req.userId}
          AND d."indexStatus" = 'INDEXED'
          AND c."embedding" <=> ${literal}::vector <= ${maxDistance}
      `;
      const total = Number(countRows?.[0]?.count ?? 0);

      const rows = await prisma.$queryRaw`
        SELECT
          c."id" AS "chunkId",
          c."documentId",
          c."caseId",
          c."chunkIndex",
          c."content",
          c."page",
          d."originalName" AS "documentName",
          ca."title" AS "caseTitle",
          ca."caseNumber",
          c."embedding" <=> ${literal}::vector AS "distance"
        FROM "DocumentChunk" c
        JOIN "Document" d ON d."id" = c."documentId"
        JOIN "Case" ca ON ca."id" = c."caseId"
        WHERE c."lawyerId" = ${req.userId}
          AND d."indexStatus" = 'INDEXED'
          AND c."embedding" <=> ${literal}::vector <= ${maxDistance}
        ORDER BY "distance" ASC
        LIMIT ${limit} OFFSET ${offset}
      `;

      const data = rows.map((row) => {
        const distance = Number(row.distance);
        return {
          chunkId: row.chunkId,
          documentId: row.documentId,
          documentName: row.documentName,
          caseId: row.caseId,
          caseTitle: row.caseTitle,
          caseNumber: row.caseNumber,
          chunkIndex: row.chunkIndex,
          page: row.page ?? null,
          snippet: String(row.content ?? "").slice(0, 300),
          distance,
          similarity: Number((1 - distance).toFixed(4)),
        };
      });

      return res.status(200).json({
        data,
        page,
        pageSize: limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      });
    } catch (err) {
      if (err instanceof EmbeddingError) {
        return sendError(res, err.httpStatus ?? 502, err.code, err.message);
      }
      return next(err);
    }
  }
);

export default router;
