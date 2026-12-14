import { Router } from "express";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import {
  createHearingSchema,
  HEARING_SELECT,
  hearingIdParam,
  hearingListQuerySchema,
  patchHearingSchema,
} from "../hearings.js";

const router = Router({ mergeParams: true });
router.use(requireAuth, requireRole("LAWYER"));

// All hearing operations are scoped by case ownership (lawyer from the
// token only) and, for single-hearing operations, by hearing id + case id
// + lawyer id together. Cross-lawyer access always surfaces as 404.
async function requireOwnedCase(req, res) {
  const parsed = caseIdParam.safeParse(req.params.caseId);
  if (!parsed.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.", validationDetails(parsed.error));
    return null;
  }
  const owned = await prisma.case.findFirst({
    where: { id: parsed.data, lawyerId: req.userId },
    select: { id: true },
  });
  if (!owned) {
    sendError(res, 404, "NOT_FOUND", "Case not found.");
    return null;
  }
  return parsed.data;
}

async function findOwnedHearing(req, res, caseId) {
  const parsed = hearingIdParam.safeParse(req.params.hearingId);
  if (!parsed.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid hearing id.", validationDetails(parsed.error));
    return null;
  }
  const hearing = await prisma.hearing.findFirst({
    where: { id: parsed.data, caseId, lawyerId: req.userId },
    select: { id: true },
  });
  if (!hearing) {
    sendError(res, 404, "NOT_FOUND", "Hearing not found.");
    return null;
  }
  return hearing;
}

router.post("/", async (req, res, next) => {
  try {
    const caseId = await requireOwnedCase(req, res);
    if (!caseId) return undefined;

    const parsed = createHearingSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }
    const { hearingDate, court, purpose, status, notes } = parsed.data;

    const hearing = await prisma.hearing.create({
      data: {
        caseId,
        lawyerId: req.userId,
        hearingDate,
        court: court ?? null,
        purpose: purpose ?? null,
        status: status ?? "SCHEDULED",
        notes: notes ?? null,
      },
      select: HEARING_SELECT,
    });
    return res.status(201).json({ hearing });
  } catch (err) {
    return next(err);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const caseId = await requireOwnedCase(req, res);
    if (!caseId) return undefined;

    const parsed = hearingListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid query parameters.", validationDetails(parsed.error));
    }
    const { status, when } = parsed.data;

    const where = { caseId, lawyerId: req.userId };
    if (status) where.status = status;
    if (when === "upcoming") where.hearingDate = { gte: new Date() };
    if (when === "past") where.hearingDate = { lt: new Date() };

    const hearings = await prisma.hearing.findMany({
      where,
      orderBy: { hearingDate: "asc" },
      select: HEARING_SELECT,
    });
    return res.status(200).json({ data: hearings });
  } catch (err) {
    return next(err);
  }
});

router.patch("/:hearingId", async (req, res, next) => {
  try {
    const caseId = await requireOwnedCase(req, res);
    if (!caseId) return undefined;

    const existing = await findOwnedHearing(req, res, caseId);
    if (!existing) return undefined;

    const parsed = patchHearingSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }

    const data = {};
    for (const field of ["hearingDate", "court", "purpose", "status", "notes"]) {
      if (parsed.data[field] !== undefined) data[field] = parsed.data[field];
    }

    const hearing = await prisma.hearing.update({
      where: { id: existing.id },
      data,
      select: HEARING_SELECT,
    });
    return res.status(200).json({ hearing });
  } catch (err) {
    return next(err);
  }
});

router.delete("/:hearingId", async (req, res, next) => {
  try {
    const caseId = await requireOwnedCase(req, res);
    if (!caseId) return undefined;

    const existing = await findOwnedHearing(req, res, caseId);
    if (!existing) return undefined;

    await prisma.hearing.delete({ where: { id: existing.id } });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

export default router;
