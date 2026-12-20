import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { documentIdParam } from "../documents.js";
import {
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  deleteStorageObject,
  getObjectBuffer,
  getStorageObjectMetadata,
  STORAGE_URL_EXPIRY_SECONDS,
} from "../storage.js";
import { validateDocumentMetadata } from "../documents.js";
import { validateFileSignature } from "../fileSignatures.js";
import { scanBuffer, ScannerNotConfiguredError, ScannerUnavailableError } from "../scanner.js";
import { clientUploadRateLimiter } from "../rateLimit.js";
import { audit } from "../audit.js";
import { isOverdueRequest, sanitizeSubmission } from "../documentRequests.js";
import { classifyDocument, DOCUMENT_CATEGORIES } from "../missingDocuments.js";

const CATEGORY_LABELS = new Map(DOCUMENT_CATEGORIES.map((c) => [c.key, c.label]));

const router = Router();
router.use(requireAuth, requireRole("CLIENT"));

// Restricted client portal (Phase 6.1). Every query is triple-scoped: the
// authenticated user's linked Client record, that client's cases, and the
// owning lawyer relationship. Clients only ever see: their cases' basic
// fields, hearings (date/court/purpose/status only — never notes), and
// documents their lawyer explicitly shared. Anything else is a uniform 404.

async function resolvePortalClient(req, res) {
  const client = await prisma.client.findFirst({
    where: { userId: req.userId },
    select: { id: true, lawyerId: true, name: true },
  });
  if (!client) {
    sendError(res, 404, "NOT_FOUND", "Client portal not found.");
    return null;
  }
  return client;
}

const portalCaseSelect = {
  id: true,
  title: true,
  caseNumber: true,
  court: true,
  type: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  // Advocate display name only — never the lawyer's id or account data.
  lawyer: { select: { name: true } },
};

const portalHearingSelect = {
  id: true,
  hearingDate: true,
  court: true,
  purpose: true,
  status: true,
};

function flattenCaseRef(row) {
  if (!row?.case) return row;
  const { case: caseRef, ...rest } = row;
  return { ...rest, caseId: caseRef.id, caseTitle: caseRef.title, caseNumber: caseRef.caseNumber };
}

const portalCaseRefSelect = { select: { id: true, title: true, caseNumber: true } };

router.get("/cases", async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;

    const cases = await prisma.case.findMany({
      where: { clientId: portalClient.id, lawyerId: portalClient.lawyerId },
      orderBy: { updatedAt: "desc" },
      select: portalCaseSelect,
    });
    return res.status(200).json({ data: cases });
  } catch (err) {
    return next(err);
  }
});

router.get("/cases/:caseId", async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;

    const parsed = caseIdParam.safeParse(req.params.caseId);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.", validationDetails(parsed.error));
    }

    const caseRecord = await prisma.case.findFirst({
      where: { id: parsed.data, clientId: portalClient.id, lawyerId: portalClient.lawyerId },
      select: portalCaseSelect,
    });
    if (!caseRecord) {
      return sendError(res, 404, "NOT_FOUND", "Case not found.");
    }

    const hearings = await prisma.hearing.findMany({
      where: { caseId: caseRecord.id, lawyerId: portalClient.lawyerId },
      orderBy: { hearingDate: "asc" },
      select: portalHearingSelect,
    });

    const caseRequests = await prisma.documentRequest.findMany({
      where: { caseId: caseRecord.id, clientId: portalClient.id, lawyerId: portalClient.lawyerId },
      orderBy: { createdAt: "asc" },
      select: { id: true, title: true, status: true, createdAt: true },
    });

    const sharedDocuments = await prisma.document.findMany({
      where: { caseId: caseRecord.id, sharedWithClient: true },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        originalName: true,
        mimeType: true,
        size: true,
        createdAt: true,
        structured: true,
      },
    });

    const now = new Date();
    const timeline = [
      { type: "case_created", title: "Case opened", date: caseRecord.createdAt },
      ...hearings.map((h) => ({
        type: "hearing",
        title: h.purpose || "Hearing",
        date: h.hearingDate,
        court: h.court,
        status: h.status,
        upcoming: h.status === "SCHEDULED" && h.hearingDate >= now,
      })),
      ...sharedDocuments.map((d) => ({
        type: "document_shared",
        title: "Document shared with you",
        date: d.createdAt,
        documentName: d.originalName,
      })),
      ...caseRequests.map((r) => ({
        type: "document_requested",
        title: `Document requested: ${r.title}`,
        date: r.createdAt,
        status: r.status,
      })),
    ].sort((a, b) => new Date(a.date) - new Date(b.date));

    return res.status(200).json({
      case: caseRecord,
      client: { name: portalClient.name },
      hearings,
      timeline,
      // Category label only — structured content itself is never exposed.
      sharedDocuments: sharedDocuments.map(({ structured, ...doc }) => {
        const key = classifyDocument({ ...doc, structured });
        return { ...doc, category: key ? { key, label: CATEGORY_LABELS.get(key) } : null };
      }),
    });
  } catch (err) {
    return next(err);
  }
});

const portalParamsSchema = z.object({
  caseId: caseIdParam,
  documentId: documentIdParam,
});

router.get("/cases/:caseId/documents/:documentId/download", async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;

    const parsed = portalParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid id.", validationDetails(parsed.error));
    }
    const { caseId, documentId } = parsed.data;

    const caseRecord = await prisma.case.findFirst({
      where: { id: caseId, clientId: portalClient.id, lawyerId: portalClient.lawyerId },
      select: { id: true },
    });
    if (!caseRecord) {
      return sendError(res, 404, "NOT_FOUND", "Case not found.");
    }

    const document = await prisma.document.findFirst({
      where: { id: documentId, caseId: caseRecord.id, sharedWithClient: true },
      select: { objectKey: true, originalName: true, mimeType: true },
    });
    if (!document) {
      return sendError(res, 404, "NOT_FOUND", "Document not found.");
    }

    const downloadUrl = await createPresignedDownloadUrl(document);
    return res.status(200).json({ downloadUrl, expiresIn: STORAGE_URL_EXPIRY_SECONDS });
  } catch (err) {
    return next(err);
  }
});

// --- Portal dashboard / documents / hearings (cross-case aggregates) ------
// Same triple-scoping as the per-case routes above: linked client record +
// its lawyer's cases. Hearing notes and document structured content are
// never selected.

router.get("/dashboard", async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;

    const scope = { clientId: portalClient.id, lawyerId: portalClient.lawyerId };
    const [cases, upcoming, pending, calendarHearings] = await Promise.all([
      prisma.case.findMany({ where: scope, orderBy: { updatedAt: "desc" }, select: portalCaseSelect }),
      prisma.hearing.findMany({
        where: {
          lawyerId: portalClient.lawyerId,
          status: "SCHEDULED",
          hearingDate: { gte: new Date() },
          case: scope,
        },
        orderBy: { hearingDate: "asc" },
        select: { ...portalHearingSelect, case: portalCaseRefSelect },
      }),
      prisma.documentRequest.findMany({
        where: { ...scope, status: { in: ["REQUESTED", "REJECTED"] } },
        orderBy: { dueDate: "asc" },
        select: {
          id: true, title: true, status: true, dueDate: true,
          createdAt: true, case: portalCaseRefSelect,
        },
      }),
      prisma.hearing.findMany({
        where: {
          lawyerId: portalClient.lawyerId,
          status: { not: "CANCELLED" },
          case: scope,
        },
        orderBy: { hearingDate: "asc" },
        select: { ...portalHearingSelect, case: portalCaseRefSelect },
      }),
    ]);

    const calendarEvents = [
      ...calendarHearings.map((h) => {
        const flat = flattenCaseRef(h);
        return {
          kind: "HEARING",
          id: flat.id,
          date: flat.hearingDate,
          title: flat.purpose || "Hearing",
          status: flat.status,
          court: flat.court,
          caseId: flat.caseId,
          caseTitle: flat.caseTitle,
          caseNumber: flat.caseNumber,
        };
      }),
      ...pending
        .filter((r) => r.dueDate)
        .map((r) => {
          const flat = flattenCaseRef(r);
          return {
            kind: "DOCUMENT_REQUEST",
            id: flat.id,
            date: flat.dueDate,
            title: flat.title,
            status: flat.status,
            court: null,
            caseId: flat.caseId,
            caseTitle: flat.caseTitle,
            caseNumber: flat.caseNumber,
          };
        }),
    ].sort((a, b) => new Date(a.date) - new Date(b.date));

    return res.status(200).json({
      client: { name: portalClient.name },
      counts: {
        totalCases: cases.length,
        activeCases: cases.filter((c) => c.status !== "CLOSED").length,
        upcomingHearings: upcoming.length,
        pendingDocumentRequests: pending.length,
      },
      recentCases: cases.slice(0, 5),
      upcomingHearings: upcoming.slice(0, 5).map(flattenCaseRef),
      pendingRequests: pending.slice(0, 5).map((r) => ({ ...flattenCaseRef(r), overdue: isOverdueRequest(r) })),
      calendarEvents,
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/documents", async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;

    const documents = await prisma.document.findMany({
      where: {
        sharedWithClient: true,
        case: { clientId: portalClient.id, lawyerId: portalClient.lawyerId },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, originalName: true, mimeType: true, size: true, createdAt: true,
        structured: true, case: portalCaseRefSelect,
      },
    });

    return res.status(200).json({
      data: documents.map(({ structured, ...doc }) => {
        const key = classifyDocument({ ...doc, structured });
        return {
          ...flattenCaseRef(doc),
          category: key ? { key, label: CATEGORY_LABELS.get(key) } : null,
        };
      }),
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/hearings", async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;

    const hearings = await prisma.hearing.findMany({
      where: {
        lawyerId: portalClient.lawyerId,
        case: { clientId: portalClient.id, lawyerId: portalClient.lawyerId },
      },
      orderBy: { hearingDate: "asc" },
      select: { ...portalHearingSelect, case: portalCaseRefSelect },
    });

    return res.status(200).json({ data: hearings.map(flattenCaseRef) });
  } catch (err) {
    return next(err);
  }
});

// --- Client document requests (Phase 7) -----------------------------------
// Requests are scoped to the linked client record + its lawyer. Uploads land
// in quarantine/ storage, are content-verified and malware-scanned, and only
// become ordinary case documents when the lawyer accepts them (still private
// until explicitly shared). Storage keys are never exposed.

const QUARANTINE_KEY_PATTERN = /^quarantine\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function presentPortalRequest(docRequest) {
  return {
    id: docRequest.id,
    caseId: docRequest.caseId,
    caseTitle: docRequest.case?.title ?? null,
    caseNumber: docRequest.case?.caseNumber ?? null,
    title: docRequest.title,
    description: docRequest.description,
    dueDate: docRequest.dueDate,
    priority: docRequest.priority,
    status: docRequest.status,
    reviewReason: docRequest.reviewReason,
    overdue: isOverdueRequest(docRequest),
    createdAt: docRequest.createdAt,
    updatedAt: docRequest.updatedAt,
    submissions: (docRequest.submissions || []).map((s) => {
      const { documentRequestId, ...safe } = sanitizeSubmission(s);
      void documentRequestId;
      return safe;
    }),
  };
}

async function findOwnedPortalRequest(req, res, portalClient) {
  const parsed = z.string().uuid().safeParse(req.params.requestId);
  if (!parsed.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid request id.", validationDetails(parsed.error));
    return null;
  }
  const docRequest = await prisma.documentRequest.findFirst({
    where: { id: parsed.data, clientId: portalClient.id, lawyerId: portalClient.lawyerId },
    include: {
      submissions: { orderBy: { submittedAt: "asc" } },
      case: { select: { title: true, caseNumber: true } },
    },
  });
  if (!docRequest) {
    sendError(res, 404, "NOT_FOUND", "Document request not found.");
    return null;
  }
  return docRequest;
}

router.get("/requests", async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;
    const requests = await prisma.documentRequest.findMany({
      where: { clientId: portalClient.id, lawyerId: portalClient.lawyerId },
      orderBy: { createdAt: "desc" },
      include: {
        submissions: { orderBy: { submittedAt: "asc" } },
        case: { select: { title: true, caseNumber: true } },
      },
    });
    return res.status(200).json({ data: requests.map(presentPortalRequest) });
  } catch (err) {
    return next(err);
  }
});

router.get("/requests/:requestId", async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;
    const docRequest = await findOwnedPortalRequest(req, res, portalClient);
    if (!docRequest) return undefined;
    return res.status(200).json({ request: presentPortalRequest(docRequest) });
  } catch (err) {
    return next(err);
  }
});

router.post("/requests/:requestId/upload-url", clientUploadRateLimiter, async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;
    const docRequest = await findOwnedPortalRequest(req, res, portalClient);
    if (!docRequest) return undefined;
    if (docRequest.status !== "REQUESTED" && docRequest.status !== "REJECTED") {
      return sendError(res, 409, "INVALID_STATE", "This request is not accepting uploads right now.");
    }

    const details = validateDocumentMetadata(req.body);
    if (details.length > 0) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid file metadata.", details);
    }
    const { originalName, mimeType, size } = req.body;
    const uploadKey = `quarantine/${randomUUID()}`;
    const uploadUrl = await createPresignedUploadUrl({
      objectKey: uploadKey,
      mimeType,
      size,
      originalName,
    });
    return res.status(200).json({ uploadUrl, uploadKey, expiresIn: STORAGE_URL_EXPIRY_SECONDS });
  } catch (err) {
    return next(err);
  }
});

const submitSchema = z.object({
  uploadKey: z.string().regex(QUARANTINE_KEY_PATTERN),
  originalName: z.string().trim().min(1).max(255),
  mimeType: z.string().min(1).max(200),
  size: z.number().int().positive(),
});

router.post("/requests/:requestId/submit", clientUploadRateLimiter, async (req, res, next) => {
  try {
    const portalClient = await resolvePortalClient(req, res);
    if (!portalClient) return undefined;
    const docRequest = await findOwnedPortalRequest(req, res, portalClient);
    if (!docRequest) return undefined;
    if (docRequest.status !== "REQUESTED" && docRequest.status !== "REJECTED") {
      return sendError(res, 409, "INVALID_STATE", "This request is not accepting uploads right now.");
    }

    const parsed = submitSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid submission.", validationDetails(parsed.error));
    }
    const { uploadKey, originalName, mimeType, size } = parsed.data;
    const metaDetails = validateDocumentMetadata({ originalName, mimeType, size });
    if (metaDetails.length > 0) {
      return sendError(res, 400, "VALIDATION_ERROR", "Invalid file metadata.", metaDetails);
    }

    // Verify the actual uploaded object: existence, declared size/type,
    // and magic bytes. Any mismatch deletes the quarantined object.
    let metadata;
    try {
      metadata = await getStorageObjectMetadata(uploadKey);
    } catch (err) {
      if (err?.code === "UPLOAD_NOT_FOUND") {
        return sendError(res, 400, "UPLOAD_NOT_FOUND", "Uploaded file was not found.");
      }
      throw err;
    }
    if (metadata.size !== size || metadata.mimeType !== mimeType) {
      await deleteStorageObject(uploadKey).catch(() => {});
      return sendError(res, 400, "UPLOAD_MISMATCH", "Uploaded file does not match the declared file.");
    }

    const buffer = await getObjectBuffer(uploadKey);
    const prefix = buffer.subarray(0, 512);
    if (!validateFileSignature(mimeType, prefix)) {
      await deleteStorageObject(uploadKey).catch(() => {});
      return sendError(res, 400, "UPLOAD_MISMATCH", "File contents do not match the declared file type.");
    }

    // Malware scan: unconfigured/unavailable scanner fails SAFE (503) and
    // the object stays quarantined — never treated as clean by default.
    let scan;
    try {
      scan = await scanBuffer(buffer);
    } catch (err) {
      if (err instanceof ScannerNotConfiguredError || err instanceof ScannerUnavailableError) {
        return sendError(res, err.httpStatus, err.code, err.message);
      }
      throw err;
    }
    if (scan.infected) {
      await deleteStorageObject(uploadKey).catch(() => {});
      return sendError(res, 400, "MALICIOUS_FILE", "This file failed a security scan and was rejected.");
    }

    const submission = await prisma.$transaction(async (tx) => {
      const created = await tx.documentRequestSubmission.create({
        data: {
          documentRequestId: docRequest.id,
          storageKey: uploadKey,
          originalName,
          mimeType,
          size,
        },
      });
      await tx.documentRequest.update({
        where: { id: docRequest.id },
        data: { status: "UPLOADED", reviewReason: null },
      });
      return created;
    });

    await audit(req, { action: "DOCUMENT_REQUEST_SUBMITTED", resourceType: "DocumentRequestSubmission", resourceId: submission.id });
    return res.status(201).json({ submission: sanitizeSubmission(submission) });
  } catch (err) {
    return next(err);
  }
});

export default router;
