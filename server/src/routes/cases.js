import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma.js";
import {
  isForeignKeyRestrictViolation,
  sendError,
  validationDetails,
} from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { audit } from "../audit.js";
import { toOrderBy, toPageMeta } from "../pagination.js";
import {
  CASE_WITH_CLIENT_SELECT,
  caseIdParam,
  caseListSchema,
  createCaseSchema,
  patchCaseSchema,
} from "../cases.js";

const router = Router();

router.use(requireAuth, requireRole("LAWYER"));

function isKnownError(err, code) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;
}

async function ownsClient(clientId, lawyerId) {
  const client = await prisma.client.findFirst({
    where: { id: clientId, lawyerId },
    select: { id: true },
  });
  return Boolean(client);
}

router.post("/", async (req, res, next) => {
  try {
    const parsed = createCaseSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }
    const { title, caseNumber, clientId, court, type, opposingParty, status } = parsed.data;
    if (!(await ownsClient(clientId, req.userId))) {
      return sendError(res, 404, "NOT_FOUND", "Client not found.");
    }

    try {
      const caseRecord = await prisma.case.create({
        data: {
          title,
          caseNumber,
          clientId,
          court: court ?? null,
          type: type ?? null,
          opposingParty: opposingParty ?? null,
          status: status ?? "OPEN",
          lawyerId: req.userId,
        },
        select: CASE_WITH_CLIENT_SELECT,
      });
      await audit(req, { action: "CASE_CREATED", resourceType: "Case", resourceId: caseRecord.id });
      return res.status(201).json({ case: caseRecord });
    } catch (err) {
      if (isKnownError(err, "P2002")) {
        return sendError(res, 409, "CASE_NUMBER_IN_USE", "Case number is already in use.");
      }
      throw err;
    }
  } catch (err) {
    return next(err);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const parsed = caseListSchema.safeParse(req.query);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid query parameters.", validationDetails(parsed.error));
    }
    const { page, pageSize, q, sortBy, order, status, clientId } = parsed.data;
    const where = { lawyerId: req.userId };
    if (q) {
      const contains = { contains: q, mode: "insensitive" };
      where.OR = [
        { title: contains },
        { caseNumber: contains },
        { court: contains },
        { type: contains },
        { opposingParty: contains },
      ];
    }
    if (status) where.status = status;
    if (clientId) where.clientId = clientId;

    const [rows, total] = await Promise.all([
      prisma.case.findMany({
        where,
        orderBy: toOrderBy(sortBy, order),
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: CASE_WITH_CLIENT_SELECT,
      }),
      prisma.case.count({ where }),
    ]);
    return res.status(200).json({ data: rows, ...toPageMeta(page, pageSize, total) });
  } catch (err) {
    return next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const id = caseIdParam.safeParse(req.params.id);
    if (!id.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.", validationDetails(id.error));
    }
    const caseRecord = await prisma.case.findFirst({
      where: { id: id.data, lawyerId: req.userId },
      select: CASE_WITH_CLIENT_SELECT,
    });
    if (!caseRecord) {
      return sendError(res, 404, "NOT_FOUND", "Case not found.");
    }
    return res.status(200).json({ case: caseRecord });
  } catch (err) {
    return next(err);
  }
});

router.patch("/:id", async (req, res, next) => {
  try {
    const id = caseIdParam.safeParse(req.params.id);
    if (!id.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.", validationDetails(id.error));
    }
    const parsed = patchCaseSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }
    const data = {};
    for (const field of ["title", "caseNumber", "clientId", "court", "type", "opposingParty", "status"]) {
      if (parsed.data[field] !== undefined) data[field] = parsed.data[field];
    }
    if (data.clientId && !(await ownsClient(data.clientId, req.userId))) {
      return sendError(res, 404, "NOT_FOUND", "Client not found.");
    }

    try {
      const caseRecord = await prisma.case.update({
        where: { id: id.data, lawyerId: req.userId },
        data,
        select: CASE_WITH_CLIENT_SELECT,
      });
      return res.status(200).json({ case: caseRecord });
    } catch (err) {
      if (isKnownError(err, "P2025")) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }
      if (isKnownError(err, "P2002")) {
        return sendError(res, 409, "CASE_NUMBER_IN_USE", "Case number is already in use.");
      }
      throw err;
    }
  } catch (err) {
    return next(err);
  }
});

router.delete("/:id", async (req, res, next) => {
  try {
    const id = caseIdParam.safeParse(req.params.id);
    if (!id.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.", validationDetails(id.error));
    }
    // Hearings restrict case deletion (Phase 5.1): surface a clear 409
    // instead of a raw foreign-key failure, and never cascade-delete them.
    const hearingCount = await prisma.hearing.count({
      where: { caseId: id.data, lawyerId: req.userId },
    });
    if (hearingCount > 0) {
      return sendError(res, 409, "CASE_HAS_HEARINGS", "Case cannot be deleted while hearings exist.");
    }
    const taskCount = await prisma.task.count({
      where: { caseId: id.data, lawyerId: req.userId },
    });
    if (taskCount > 0) {
      return sendError(res, 409, "CASE_HAS_TASKS", "Case cannot be deleted while tasks exist.");
    }
    try {
      await prisma.case.delete({
        where: { id: id.data, lawyerId: req.userId },
        select: { id: true },
      });
      await audit(req, { action: "CASE_DELETED", resourceType: "Case", resourceId: id.data });
      return res.status(204).end();
    } catch (err) {
      if (isKnownError(err, "P2025")) {
        return sendError(res, 404, "NOT_FOUND", "Case not found.");
      }
      if (isForeignKeyRestrictViolation(err)) {
        return sendError(res, 409, "CASE_HAS_DOCUMENTS", "Case cannot be deleted while documents exist.");
      }
      throw err;
    }
  } catch (err) {
    return next(err);
  }
});

export default router;
