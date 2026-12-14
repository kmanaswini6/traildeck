import { z } from "zod";

export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"];
export const TASK_STATUSES = ["PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

export const PRIORITY_RANK = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export const TASK_SELECT = {
  id: true,
  lawyerId: true,
  caseId: true,
  title: true,
  description: true,
  dueAt: true,
  priority: true,
  status: true,
  notes: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
  case: {
    select: {
      id: true,
      title: true,
      caseNumber: true,
      client: { select: { id: true, name: true } },
    },
  },
};

export const taskIdParam = z.string().uuid();

const dueAtSchema = z
  .union([z.iso.datetime({ offset: true }), z.iso.date()])
  .transform((value) => new Date(value));

const emptyToNull = (value) => (value === "" ? null : value);
const optionalText = (max) => z.preprocess(emptyToNull, z.string().trim().max(max).nullish());
const optionalCaseId = z.preprocess(
  emptyToNull,
  z.string().uuid().nullish()
);

const editableFields = {
  title: z.string().trim().min(1).max(200),
  description: optionalText(2000),
  notes: optionalText(2000),
  dueAt: dueAtSchema.nullable().optional(),
  priority: z.enum(TASK_PRIORITIES),
  status: z.enum(TASK_STATUSES),
  caseId: optionalCaseId,
};

export const createTaskSchema = z.object({
  title: editableFields.title,
  description: editableFields.description,
  notes: editableFields.notes,
  dueAt: editableFields.dueAt,
  priority: editableFields.priority.optional(),
  status: editableFields.status.optional(),
  caseId: editableFields.caseId,
});

export const patchTaskSchema = z
  .object({
    title: editableFields.title.optional(),
    description: editableFields.description,
    notes: editableFields.notes,
    dueAt: editableFields.dueAt,
    priority: editableFields.priority.optional(),
    status: editableFields.status.optional(),
    caseId: editableFields.caseId,
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Provide at least one field to update.",
  });

export const taskListQuerySchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  caseId: z.string().uuid().optional(),
  when: z.enum(["overdue", "today", "upcoming"]).optional(),
  q: z.string().trim().max(100).optional(),
  sortBy: z.enum(["dueAt", "priority", "createdAt"]).default("dueAt"),
  order: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
