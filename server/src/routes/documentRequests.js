import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { audit } from "../audit.js";
import {
  copyStorageObject,
  createPresignedDownloadUrl,
  deleteStorageObject,
  STORAGE_URL_EXPIRY_SECONDS,
} from "../storage.js";
import {
  createDocumentRequestSchema,
  DOCUMENT_REQUEST_STATUSES,
  isOverdueRequest,
  patchDocumentRequestSchema,
  rejectSubmissionSchema,
  sanitizeSubmission,
} from "../documentRequests.js";

const router = Router({ mergeParams: true });
router.use(requireAuth, requireRole("LAWYER"));

// Lawyer document-request workflow (Phase 7). Recipient client is always
// the case's own client (derived server-side). Submissions stay in
// quarantine storage until acceptance copies them into the case's normal
// document collection as a PRIVATE Document (sharedWithClient=false);
// sharing remains a separate explicit lawyer toggle.

async function requireOwnedCase(req, res) {
  const parsed = caseIdParam.safeParse(req.params.caseId);
  if (!parsed.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.", validationDetails(parsed.error));
    return null;
  }
  const owned = await prisma.case.findFirst({
    where: { id: parsed.data, lawyerId: req.userId },
    select: { id: true, clientId: true },
  });
  if (!owned) {
    sendError(res, 404, "NOT_FOUND", "Case not found.");
    return null;
  }
  return owned;
}

const requestIdSchema = z.string().uuid();
const submissionIdSchema = z.string().uuid();

async function findOwnedRequest(req, res, caseId) {
  const parsed = requestIdSchema.safeParse(req.params.requestId);
  if (!parsed.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid request id.", validationDetails(parsed.error));
    return null;
  }
  const docRequest = await prisma.documentRequest.findFirst({
    where: { id: parsed.data, caseId, lawyerId: req.userId },
    include: {
      submissions: { orderBy: { submittedAt: "asc" } },
      client: { select: { id: true, name: true } },
    },
  });
  if (!docRequest) {
    sendError(res, 404, "NOT_FOUND", "Document request not found.");
    return null;
  }
  return docRequest;
}

function presentRequest(docRequest) {
  const { submissions, ...rest } = docRequest;
  return {
    ...rest,
    overdue: isOverdueRequest(docRequest),
    submissions: (submissions || []).map(sanitizeSubmission),
  };
}

router.post("/", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;

    const parsed = createDocumentRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }
    if (parsed.data.clientId && parsed.data.clientId !== caseRecord.clientId) {
      return sendError(res, 400, "VALIDATION_ERROR", "Request recipient must be the case client.");
    }

    const docRequest = await prisma.documentRequest.create({
      data: {
        caseId: caseRecord.id,
        lawyerId: req.userId,
        clientId: caseRecord.clientId,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        dueDate: parsed.data.dueDate ?? null,
        priority: parsed.data.priority ?? "MEDIUM",
      },
      include: { submissions: true, client: { select: { id: true, name: true } } },
    });
    await audit(req, { action: "DOCUMENT_REQUEST_CREATED", resourceType: "DocumentRequest", resourceId: docRequest.id });
    return res.status(201).json({ request: presentRequest(docRequest) });
  } catch (err) {
    return next(err);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;

    const parsedStatus = z.enum(DOCUMENT_REQUEST_STATUSES).optional().safeParse(req.query.status);
    if (!parsedStatus.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid status filter.", validationDetails(parsedStatus.error));
    }

    const requests = await prisma.documentRequest.findMany({
      where: {
        caseId: caseRecord.id,
        lawyerId: req.userId,
        ...(parsedStatus.data ? { status: parsedStatus.data } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        submissions: { orderBy: { submittedAt: "asc" } },
        client: { select: { id: true, name: true } },
      },
    });
    return res.status(200).json({ data: requests.map(presentRequest) });
  } catch (err) {
    return next(err);
  }
});

router.get("/:requestId", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;
    const docRequest = await findOwnedRequest(req, res, caseRecord.id);
    if (!docRequest) return undefined;
    return res.status(200).json({ request: presentRequest(docRequest) });
  } catch (err) {
    return next(err);
  }
});

router.patch("/:requestId", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;
    const docRequest = await findOwnedRequest(req, res, caseRecord.id);
    if (!docRequest) return undefined;

    if (docRequest.status === "ACCEPTED" || docRequest.status === "CANCELLED") {
      return sendError(res, 409, "INVALID_STATE", "Only open requests can be edited.");
    }
    const parsed = patchDocumentRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }
    const data = {};
    for (const field of ["title", "description", "dueDate", "priority"]) {
      if (parsed.data[field] !== undefined) data[field] = parsed.data[field];
    }
    const updated = await prisma.documentRequest.update({
      where: { id: docRequest.id },
      data,
      include: {
        submissions: { orderBy: { submittedAt: "asc" } },
        client: { select: { id: true, name: true } },
      },
    });
    await audit(req, { action: "DOCUMENT_REQUEST_UPDATED", resourceType: "DocumentRequest", resourceId: docRequest.id });
    return res.status(200).json({ request: presentRequest(updated) });
  } catch (err) {
    return next(err);
  }
});

router.post("/:requestId/cancel", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;
    const docRequest = await findOwnedRequest(req, res, caseRecord.id);
    if (!docRequest) return undefined;
    if (docRequest.status === "ACCEPTED") {
      return sendError(res, 409, "INVALID_STATE", "Accepted requests cannot be cancelled.");
    }
    const updated = await prisma.documentRequest.update({
      where: { id: docRequest.id },
      data: { status: "CANCELLED" },
      include: {
        submissions: { orderBy: { submittedAt: "asc" } },
        client: { select: { id: true, name: true } },
      },
    });
    await audit(req, { action: "DOCUMENT_REQUEST_CANCELLED", resourceType: "DocumentRequest", resourceId: docRequest.id });
    return res.status(200).json({ request: presentRequest(updated) });
  } catch (err) {
    return next(err);
  }
});

router.post("/:requestId/request-replacement", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;
    const docRequest = await findOwnedRequest(req, res, caseRecord.id);
    if (!docRequest) return undefined;
    if (docRequest.status !== "ACCEPTED" && docRequest.status !== "REJECTED") {
      return sendError(res, 409, "INVALID_STATE", "Only accepted or rejected requests can be reopened for a replacement.");
    }
    const updated = await prisma.documentRequest.update({
      where: { id: docRequest.id },
      data: { status: "REQUESTED", reviewReason: null },
      include: {
        submissions: { orderBy: { submittedAt: "asc" } },
        client: { select: { id: true, name: true } },
      },
    });
    await audit(req, { action: "DOCUMENT_REQUEST_REPLACEMENT_REQUESTED", resourceType: "DocumentRequest", resourceId: docRequest.id });
    return res.status(200).json({ request: presentRequest(updated) });
  } catch (err) {
    return next(err);
  }
});

async function latestPendingSubmission(req, res, docRequest) {
  const submission = [...(docRequest.submissions || [])]
    .reverse()
    .find((s) => s.status === "PENDING_REVIEW");
  if (!submission) {
    sendError(res, 409, "NO_PENDING_SUBMISSION", "There is no submission awaiting review.");
    return null;
  }
  return submission;
}

router.post("/:requestId/accept", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;
    const docRequest = await findOwnedRequest(req, res, caseRecord.id);
    if (!docRequest) return undefined;
    const submission = await latestPendingSubmission(req, res, docRequest);
    if (!submission) return undefined;

    const destinationKey = `cases/${caseRecord.id}/${randomUUID()}`;
    await copyStorageObject(submission.storageKey, destinationKey);
    try {
      await deleteStorageObject(submission.storageKey);
    } catch {
      // Copy succeeded; a lingering quarantine copy is swept by orphan cleanup.
    }

    const result = await prisma.$transaction(async (tx) => {
      const document = await tx.document.create({
        data: {
          originalName: submission.originalName,
          objectKey: destinationKey,
          mimeType: submission.mimeType,
          size: submission.size,
          caseId: caseRecord.id,
          status: "PENDING",
          sharedWithClient: false,
        },
        select: { id: true, originalName: true, sharedWithClient: true },
      });
      await tx.documentRequestSubmission.update({
        where: { id: submission.id },
        data: { status: "ACCEPTED", reviewedAt: new Date(), documentId: document.id, storageKey: destinationKey },
      });
      const updatedRequest = await tx.documentRequest.update({
        where: { id: docRequest.id },
        data: { status: "ACCEPTED", reviewReason: null },
        include: {
          submissions: { orderBy: { submittedAt: "asc" } },
          client: { select: { id: true, name: true } },
        },
      });
      return { document, updatedRequest };
    });

    await audit(req, { action: "DOCUMENT_REQUEST_ACCEPTED", resourceType: "DocumentRequest", resourceId: docRequest.id });
    return res.status(200).json({
      request: presentRequest(result.updatedRequest),
      document: result.document,
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/:requestId/reject", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;
    const docRequest = await findOwnedRequest(req, res, caseRecord.id);
    if (!docRequest) return undefined;

    const parsed = rejectSubmissionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid request body.", validationDetails(parsed.error));
    }
    const submission = await latestPendingSubmission(req, res, docRequest);
    if (!submission) return undefined;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.documentRequestSubmission.update({
        where: { id: submission.id },
        data: { status: "REJECTED", rejectionReason: parsed.data.reason, reviewedAt: new Date() },
      });
      return tx.documentRequest.update({
        where: { id: docRequest.id },
        data: { status: "REJECTED", reviewReason: parsed.data.reason },
        include: {
          submissions: { orderBy: { submittedAt: "asc" } },
          client: { select: { id: true, name: true } },
        },
      });
    });

    await audit(req, { action: "DOCUMENT_REQUEST_REJECTED", resourceType: "DocumentRequest", resourceId: docRequest.id });
    return res.status(200).json({ request: presentRequest(updated) });
  } catch (err) {
    return next(err);
  }
});

router.get("/:requestId/submissions/:submissionId/download", async (req, res, next) => {
  try {
    const caseRecord = await requireOwnedCase(req, res);
    if (!caseRecord) return undefined;
    const docRequest = await findOwnedRequest(req, res, caseRecord.id);
    if (!docRequest) return undefined;

    const parsedSub = submissionIdSchema.safeParse(req.params.submissionId);
    if (!parsedSub.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid submission id.", validationDetails(parsedSub.error));
    }
    const submission = (docRequest.submissions || []).find((s) => s.id === parsedSub.data);
    if (!submission) {
      return sendError(res, 404, "NOT_FOUND", "Submission not found.");
    }

    const downloadUrl = await createPresignedDownloadUrl({
      objectKey: submission.storageKey,
      originalName: submission.originalName,
      mimeType: submission.mimeType,
    });
    await audit(req, { action: "DOCUMENT_REQUEST_SUBMISSION_DOWNLOADED", resourceType: "DocumentRequestSubmission", resourceId: submission.id });
    return res.status(200).json({ downloadUrl, expiresIn: STORAGE_URL_EXPIRY_SECONDS });
  } catch (err) {
    return next(err);
  }
});

export default router;
