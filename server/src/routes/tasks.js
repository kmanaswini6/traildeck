import { Router } from "express";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { toPageMeta } from "../pagination.js";
import { audit } from "../audit.js";
import {
  createTaskSchema,
  patchTaskSchema,
  PRIORITY_RANK,
  TASK_SELECT,
  taskIdParam,
  taskListQuerySchema,
} from "../tasks.js";

const router = Router();
router.use(requireAuth, requireRole("LAWYER"));

// Lawyer tasks (Phase 7). Every operation is scoped by the token lawyer;
// case links are verified against owned cases. Sorting/filtering happens
// over the lawyer's own rows only (priority needs rank ordering Prisma
// cannot express), then pagination is applied.

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function isOpen(task) {
  return task.status === "PENDING" || task.status === "IN_PROGRESS";
}

async function assertOwnedCase(req, res, caseId) {
  if (!caseId) return true;
  const owned = await prisma.case.findFirst({
    where: { id: caseId, lawyerId: req.userId },
    select: { id: true },
  });
  if (!owned) {
    sendError(res, 404, "NOT_FOUND", "Case not found.");
    return false;
  }
  return true;
}

async function findOwnedTask(req, res) {
  const parsed = taskIdParam.safeParse(req.params.id);
  if (!parsed.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid task id.", validationDetails(parsed.error));
    return null;
  }
  const task = await prisma.task.findFirst({
    where: { id: parsed.data, lawyerId: req.userId },
    select: TASK_SELECT,
  });
  if (!task) {
    sendError(res, 404, "NOT_FOUND", "Task not found.");
    return null;
  }
  return task;
}

function applyStatusFields(data, currentStatus) {
  const result = { ...data };
  if (result.status !== undefined) {
    if (result.status === "COMPLETED") result.completedAt = new Date();
    else if (currentStatus === "COMPLETED") result.completedAt = null;
  }
  return result;
}

router.post("/", async (req, res, next) => {
  try {
    const parsed = createTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }
    const { title, description, notes, dueAt, priority, status, caseId } = parsed.data;
    if (!(await assertOwnedCase(req, res, caseId))) return undefined;

    const withStatus = applyStatusFields(
      { priority: priority ?? "MEDIUM", status: status ?? "PENDING" },
      null
    );
    const task = await prisma.task.create({
      data: {
        lawyerId: req.userId,
        caseId: caseId ?? null,
        title,
        description: description ?? null,
        notes: notes ?? null,
        dueAt: dueAt ?? null,
        priority: withStatus.priority,
        status: withStatus.status,
        completedAt: withStatus.completedAt ?? null,
      },
      select: TASK_SELECT,
    });
    await audit(req, { action: "TASK_CREATED", resourceType: "Task", resourceId: task.id });
    return res.status(201).json({ task });
  } catch (err) {
    return next(err);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const parsed = taskListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid query parameters.", validationDetails(parsed.error));
    }
    const { status, priority, caseId, when, q, sortBy, order, page, pageSize } = parsed.data;

    let tasks = await prisma.task.findMany({
      where: { lawyerId: req.userId },
      select: TASK_SELECT,
    });

    const now = Date.now();
    const todayStart = startOfToday();
    tasks = tasks.filter((task) => {
      if (status && task.status !== status) return false;
      if (priority && task.priority !== priority) return false;
      if (caseId && task.caseId !== caseId) return false;
      if (when === "overdue" && !(task.dueAt && task.dueAt.getTime() < now && isOpen(task))) return false;
      if (when === "today" && !(task.dueAt && task.dueAt.getTime() >= todayStart && task.dueAt.getTime() < todayStart + 86400000)) return false;
      if (when === "upcoming" && !(task.dueAt && task.dueAt.getTime() >= now)) return false;
      if (q) {
        const haystack = `${task.title} ${task.description || ""} ${task.notes || ""}`.toLowerCase();
        if (!haystack.includes(q.toLowerCase())) return false;
      }
      return true;
    });

    const dir = order === "desc" ? -1 : 1;
    tasks.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "priority") {
        cmp = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (cmp === 0) cmp = (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity);
      } else if (sortBy === "createdAt") {
        cmp = a.createdAt.getTime() - b.createdAt.getTime();
      } else {
        const aTime = a.dueAt ? a.dueAt.getTime() : Infinity;
        const bTime = b.dueAt ? b.dueAt.getTime() : Infinity;
        cmp = aTime - bTime;
      }
      if (cmp === 0) cmp = a.createdAt.getTime() - b.createdAt.getTime();
      return cmp * dir;
    });

    const total = tasks.length;
    const paged = tasks.slice((page - 1) * pageSize, page * pageSize);
    return res.status(200).json({ data: paged, ...toPageMeta(page, pageSize, total) });
  } catch (err) {
    return next(err);
  }
});

router.patch("/:id", async (req, res, next) => {
  try {
    const existing = await findOwnedTask(req, res);
    if (!existing) return undefined;

    const parsed = patchTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }
    if (parsed.data.caseId !== undefined && !(await assertOwnedCase(req, res, parsed.data.caseId))) {
      return undefined;
    }

    const data = {};
    for (const field of ["title", "description", "notes", "dueAt", "priority", "status", "caseId"]) {
      if (parsed.data[field] !== undefined) data[field] = parsed.data[field];
    }
    const task = await prisma.task.update({
      where: { id: existing.id },
      data: applyStatusFields(data, existing.status),
      select: TASK_SELECT,
    });
    await audit(req, { action: "TASK_UPDATED", resourceType: "Task", resourceId: task.id });
    return res.status(200).json({ task });
  } catch (err) {
    return next(err);
  }
});

router.delete("/:id", async (req, res, next) => {
  try {
    const existing = await findOwnedTask(req, res);
    if (!existing) return undefined;
    await prisma.task.delete({ where: { id: existing.id } });
    await audit(req, { action: "TASK_DELETED", resourceType: "Task", resourceId: existing.id });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

router.post("/:id/complete", async (req, res, next) => {
  try {
    const existing = await findOwnedTask(req, res);
    if (!existing) return undefined;
    if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
      return sendError(res, 409, "INVALID_TRANSITION", "Only pending or in-progress tasks can be completed.");
    }
    const task = await prisma.task.update({
      where: { id: existing.id },
      data: { status: "COMPLETED", completedAt: new Date() },
      select: TASK_SELECT,
    });
    await audit(req, { action: "TASK_COMPLETED", resourceType: "Task", resourceId: task.id });
    return res.status(200).json({ task });
  } catch (err) {
    return next(err);
  }
});

router.post("/:id/reopen", async (req, res, next) => {
  try {
    const existing = await findOwnedTask(req, res);
    if (!existing) return undefined;
    if (existing.status !== "COMPLETED") {
      return sendError(res, 409, "INVALID_TRANSITION", "Only completed tasks can be reopened.");
    }
    const task = await prisma.task.update({
      where: { id: existing.id },
      data: { status: "PENDING", completedAt: null },
      select: TASK_SELECT,
    });
    await audit(req, { action: "TASK_REOPENED", resourceType: "Task", resourceId: task.id });
    return res.status(200).json({ task });
  } catch (err) {
    return next(err);
  }
});

export default router;
