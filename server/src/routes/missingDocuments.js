import { Router } from "express";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import {
  computeMissingDocuments,
  DOCUMENT_CATEGORY_KEYS,
} from "../missingDocuments.js";

const router = Router({ mergeParams: true });
router.use(requireAuth, requireRole("LAWYER"));

// Case-scoped potentially-missing-document expectations (Phase 5.3).
// Deterministic and computed fresh on every request from the case's
// uploaded documents, so additions/removals/reclassification via
// reprocessing are reflected immediately. Dismissals are the only
// persisted state (acknowledgements per case+category).

async function requireOwnedCase(req, res) {
  const parsed = caseIdParam.safeParse(req.params.caseId);
  if (!parsed.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.", validationDetails(parsed.error));
    return null;
  }
  const owned = await prisma.case.findFirst({
    where: { id: parsed.data, lawyerId: req.userId },
    select: { id: true, title: true, type: true },
  });
  if (!owned) {
    sendError(res, 404, "NOT_FOUND", "Case not found.");
    return null;
  }
  return owned;
}

function parseCategory(req, res) {
  const category = req.params.category;
  if (!DOCUMENT_CATEGORY_KEYS.includes(category)) {
    sendError(res, 400, "VALIDATION_ERROR", "Unknown document category.");
    return null;
  }
  return category;
}

// GET /api/cases/:caseId/missing-documents
router.get("/missing-documents", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;

    const [documents, dismissals] = await Promise.all([
      prisma.document.findMany({
        where: { caseId: caseRecord.id },
        orderBy: { createdAt: "asc" },
        select: { id: true, originalName: true, mimeType: true, structured: true },
      }),
      prisma.missingDocumentDismissal.findMany({
        where: { caseId: caseRecord.id, lawyerId: req.userId },
        select: { category: true },
      }),
    ]);

    const result = computeMissingDocuments(
      caseRecord,
      documents,
      dismissals.map((d) => d.category)
    );
    return res.status(200).json({ caseId: caseRecord.id, ...result });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cases/:caseId/missing-documents/:category/dismiss
router.post("/missing-documents/:category/dismiss", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;
    const category = parseCategory(req, res);
    if (!category) return undefined;

    await prisma.missingDocumentDismissal.upsert({
      where: { caseId_category: { caseId: caseRecord.id, category } },
      create: { caseId: caseRecord.id, lawyerId: req.userId, category },
      update: {},
    });
    return res.status(200).json({ category, dismissed: true });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/cases/:caseId/missing-documents/:category/dismiss
router.delete("/missing-documents/:category/dismiss", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;
    const category = parseCategory(req, res);
    if (!category) return undefined;

    await prisma.missingDocumentDismissal.deleteMany({
      where: { caseId: caseRecord.id, lawyerId: req.userId, category },
    });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

export default router;
