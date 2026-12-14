import { z } from "zod";

export const HEARING_SELECT = {
  id: true,
  caseId: true,
  lawyerId: true,
  hearingDate: true,
  court: true,
  purpose: true,
  status: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
};

export const hearingIdParam = z.string().uuid();

export const HEARING_STATUSES = ["SCHEDULED", "COMPLETED", "ADJOURNED", "CANCELLED"];

// ISO 8601 date or datetime (with offset/Z). Date-only values parse as
// midnight UTC. Past dates are intentionally allowed (historical hearings).
const hearingDateSchema = z
  .union([z.iso.datetime({ offset: true }), z.iso.date()])
  .transform((value) => new Date(value));

const emptyToNull = (value) => (value === "" ? null : value);
const optionalText = (max) => z.preprocess(emptyToNull, z.string().trim().max(max).nullish());

const editableFields = {
  hearingDate: hearingDateSchema,
  court: optionalText(200),
  purpose: optionalText(200),
  status: z.enum(HEARING_STATUSES),
  notes: optionalText(2000),
};

export const createHearingSchema = z.object({
  hearingDate: editableFields.hearingDate,
  court: editableFields.court,
  purpose: editableFields.purpose,
  status: editableFields.status.optional(),
  notes: editableFields.notes,
});

export const patchHearingSchema = z
  .object({
    hearingDate: editableFields.hearingDate.optional(),
    court: editableFields.court,
    purpose: editableFields.purpose,
    status: editableFields.status.optional(),
    notes: editableFields.notes,
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Provide at least one field to update.",
  });

export const hearingListQuerySchema = z.object({
  status: z.enum(HEARING_STATUSES).optional(),
  when: z.enum(["upcoming", "past"]).optional(),
});
