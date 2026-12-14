import { Router } from "express";
import { prisma } from "../prisma.js";
import { sendError } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { buildCaseTimeline } from "../caseTimeline.js";

const router = Router({ mergeParams: true });

// GET /api/cases/:caseId/timeline
// Chronological events computed from existing data (no separate timeline
// table): case creation, document uploads, hearings (past and scheduled),
// and dates extracted by Phase 3 structured extraction. Extracted dates are
// heuristic guesses from document text, so they carry the explicit
// "Extracted, verify" note and are never presented as confirmed facts.
// Lawyer-only, case-ownership enforced, and no lawyerId/internal fields
// are exposed — events carry only type/date/title/origin/note/target plus
// small display extras (court/status for hearings).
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
        select: { id: true, title: true, createdAt: true },
      });
      if (!caseRecord) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }

      const [documents, hearings] = await Promise.all([
        prisma.document.findMany({
          where: { caseId: caseRecord.id },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            originalName: true,
            createdAt: true,
            structured: true,
            aiSummary: true,
            status: true,
            processedAt: true,
            failedAt: true,
            failureCount: true,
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
          },
        }),
      ]);

      const events = buildCaseTimeline({ caseRecord, documents, hearings });

      return res.status(200).json({ caseId: caseRecord.id, events });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
