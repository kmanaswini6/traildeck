import { z } from "zod";
import { TASK_PRIORITIES } from "./tasks.js";

export const DOCUMENT_REQUEST_STATUSES = [
  "REQUESTED",
  "UPLOADED",
  "UNDER_REVIEW",
  "ACCEPTED",
  "REJECTED",
  "CANCELLED",
];

const dueDateSchema = z
  .union([z.iso.datetime({ offset: true }), z.iso.date()])
  .transform((value) => new Date(value));

const emptyToNull = (value) => (value === "" ? null : value);
const optionalText = (max) => z.preprocess(emptyToNull, z.string().trim().max(max).nullish());

export const createDocumentRequestSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: optionalText(2000),
  // Optional for forward compatibility; the recipient is always derived
  // from the case's client server-side (mass-assignment safe).
  clientId: z.string().uuid().optional(),
  dueDate: dueDateSchema.nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
});

export const patchDocumentRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: optionalText(2000),
    dueDate: dueDateSchema.nullable().optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Provide at least one field to update.",
  });

export const rejectSubmissionSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export function sanitizeSubmission(submission) {
  if (!submission) return null;
  const { storageKey, ...safe } = submission;
  void storageKey;
  return safe;
}

export function isOverdueRequest(request, now = Date.now()) {
  return Boolean(
    request.dueDate &&
    new Date(request.dueDate).getTime() < now &&
    (request.status === "REQUESTED" || request.status === "REJECTED")
  );
}
