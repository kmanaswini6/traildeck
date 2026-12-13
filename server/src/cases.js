import { z } from "zod";
import { listQuerySchema } from "./pagination.js";

export const CASE_SELECT = {
  id: true,
  title: true,
  caseNumber: true,
  court: true,
  type: true,
  opposingParty: true,
  status: true,
  clientId: true,
  createdAt: true,
  updatedAt: true,
};

export const CASE_WITH_CLIENT_SELECT = {
  ...CASE_SELECT,
  client: {
    select: { id: true, name: true, email: true, phone: true },
  },
};

export const caseIdParam = z.string().uuid();

const STATUSES = ["OPEN", "IN_PROGRESS", "CLOSED"];
const emptyToNull = (value) => (value === "" ? null : value);
const optionalText = (max) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullish());

const editableFields = {
  title: z.string().trim().min(1).max(200),
  caseNumber: z.string().trim().min(1).max(50),
  clientId: z.string().uuid(),
  court: optionalText(150),
  type: optionalText(100),
  opposingParty: optionalText(200),
  status: z.enum(STATUSES),
};

export const createCaseSchema = z.object({
  title: editableFields.title,
  caseNumber: editableFields.caseNumber,
  clientId: editableFields.clientId,
  court: editableFields.court,
  type: editableFields.type,
  opposingParty: editableFields.opposingParty,
  status: editableFields.status.optional(),
});

export const patchCaseSchema = z
  .object({
    title: editableFields.title.optional(),
    caseNumber: editableFields.caseNumber.optional(),
    clientId: editableFields.clientId.optional(),
    court: editableFields.court,
    type: editableFields.type,
    opposingParty: editableFields.opposingParty,
    status: editableFields.status.optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Provide at least one field to update.",
  });

export const caseListSchema = listQuerySchema({
  sortFields: ["caseNumber", "status", "createdAt"],
  defaultSortBy: "createdAt",
  defaultOrder: "desc",
}).extend({
  status: z.enum(STATUSES).optional(),
  clientId: z.string().uuid().optional(),
});
