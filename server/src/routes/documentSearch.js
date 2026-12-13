import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { searchRateLimiter } from "../rateLimit.js";

const router = Router({ mergeParams: true });
router.use(requireAuth, requireRole("LAWYER"));

const STATUSES = ["PENDING", "PROCESSING", "COMPLETED", "FAILED"];
const MAX_QUERY_LENGTH = 200;
const MAX_PAGE_SIZE = 50;

const searchSchema = z.object({
  q: z.string().trim().max(MAX_QUERY_LENGTH).optional().default(""),
  caseId: caseIdParam.optional(),
  status: z.enum(STATUSES).optional(),
  type: z
    .string()
    .trim()
    .max(20)
    .regex(/^[a-z0-9]+$/i, "Invalid document type filter.")
    .optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional().default(20),
});

function textColumnExcerptSql() {
  return Prisma.sql`coalesce(d."extractedText" #>> '{}', '')`;
}

// GET /api/documents/search
// Searches document name, extracted text, and AI summary across the lawyer's
// own cases only. Filters: case, type, processing status. Paginated.
router.get("/search", searchRateLimiter, async (req, res, next) => {
  try {
    const parsed = searchSchema.safeParse(req.query);
    if (!parsed.success) {
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "Invalid search parameters.",
        validationDetails(parsed.error)
      );
    }

    const { q, caseId, status, type, page, pageSize } = parsed.data;

    if (caseId) {
      const ownedCase = await prisma.case.findFirst({
        where: { id: caseId, lawyerId: req.userId },
        select: { id: true },
      });
      if (!ownedCase) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }
    }

    const pattern = `%${q}%`;
    const typePattern = type ? `%${type}%` : null;
    const offset = (page - 1) * pageSize;

    const whereSql = Prisma.sql`
      WHERE c."lawyerId" = ${req.userId}
        AND (${caseId ?? null}::text IS NULL OR d."caseId" = ${caseId ?? null})
        AND (${status ?? null}::text IS NULL OR d.status = ${status ?? null})
        AND (
          ${typePattern}::text IS NULL
          OR d."originalName" ILIKE ${typePattern}
          OR d."mimeType" ILIKE ${typePattern}
        )
        AND (
          ${q} = ''
          OR d."originalName" ILIKE ${pattern}
          OR coalesce(d."extractedText"::text, '') ILIKE ${pattern}
          OR coalesce(d."aiSummary"::text, '') ILIKE ${pattern}
        )
    `;

    const countRows = await prisma.$queryRaw`
      SELECT count(*)::bigint AS count
      FROM "Document" d
      JOIN "Case" c ON c."id" = d."caseId"
      ${whereSql}
    `;
    const total = Number(countRows?.[0]?.count ?? 0);

    const rows = await prisma.$queryRaw`
      SELECT
        d."id",
        d."originalName",
        d."mimeType",
        d."size",
        d."status",
        d."caseId",
        d."createdAt",
        c."title" AS "caseTitle",
        c."caseNumber" AS "caseNumber",
        CASE
          WHEN ${q} = '' THEN 'all'
          WHEN d."originalName" ILIKE ${pattern} THEN 'name'
          WHEN coalesce(d."aiSummary"::text, '') ILIKE ${pattern} THEN 'summary'
          ELSE 'text'
        END AS "matchField",
        CASE
          WHEN ${q} = '' THEN left(${textColumnExcerptSql()}, 240)
          ELSE substring(
            ${textColumnExcerptSql()}
            FROM greatest(1, position(lower(${q}) in lower(${textColumnExcerptSql()})))
            FOR 240
          )
        END AS "excerpt"
      FROM "Document" d
      JOIN "Case" c ON c."id" = d."caseId"
      ${whereSql}
      ORDER BY d."createdAt" DESC
      LIMIT ${pageSize} OFFSET ${offset}
    `;

    const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

    return res.status(200).json({
      data: rows,
      query: q,
      filters: {
        caseId: caseId ?? null,
        status: status ?? null,
        type: type ?? null,
      },
      page,
      pageSize,
      total,
      totalPages,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
