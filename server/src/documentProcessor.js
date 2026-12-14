import { prisma } from "./prisma.js";
import { extractText } from "./extraction.js";
import { extractStructuredInfo } from "./extraction/info.js";
import { getObjectBuffer } from "./storage.js";
import { indexDocument, isEmbeddingConfigured } from "./indexing.js";

// Shared document-processing routine. Runs text extraction and the heuristic
// structured pass, persists every outcome, and never leaves a document stuck
// in PROCESSING without an error record.
//
// Crash recovery: while a run is active it heartbeats `updatedAt` every
// PROCESSING_HEARTBEAT_MS. A PROCESSING document whose updatedAt is older
// than STALE_PROCESSING_MS has no live heartbeat (the worker died), so a
// retry may atomically reclaim it — the conditional update on the stale
// updatedAt guarantees exactly one reclaimer wins. A genuinely active job
// keeps heartbeating, so its updatedAt stays fresh and reclaim is refused:
// elapsed time alone never resets a live job.

export const PROCESSING_HEARTBEAT_MS = 20_000;
export const STALE_PROCESSING_MS = 120_000;

function isStaleProcessing(updatedAt) {
  const time = new Date(updatedAt).getTime();
  return Number.isFinite(time) && Date.now() - time > STALE_PROCESSING_MS;
}

function startProcessingHeartbeat(documentId) {
  const timer = setInterval(() => {
    Promise.resolve()
      .then(() =>
        prisma.document.updateMany({
          where: { id: documentId, status: "PROCESSING" },
          data: { updatedAt: new Date() },
        })
      )
      .catch(() => {
        // Best-effort: a missed beat is tolerated by the staleness window.
      });
  }, PROCESSING_HEARTBEAT_MS);
  timer.unref?.();
  return timer;
}
export async function processDocument(documentId, caseId) {
  const document = await prisma.document.findFirst({
    where: { id: documentId, caseId },
    select: {
      id: true,
      objectKey: true,
      mimeType: true,
      size: true,
      status: true,
      failureCount: true,
      updatedAt: true,
    },
  });

  if (!document) {
    return { ok: false, code: "NOT_FOUND", message: "Document not found." };
  }

  // Duplicate-processing protection: one active run per document. The
  // conditional updates below are the atomic guards so two concurrent
  // requests cannot both start processing. A PROCESSING document with a
  // fresh heartbeat is a live job and is refused; one whose heartbeat has
  // been silent past the staleness window is reclaimable by exactly one
  // retry (the loser of the reclaim race sees ALREADY_PROCESSING).
  const alreadyProcessing = () => ({
    ok: false,
    code: "ALREADY_PROCESSING",
    message: "This document is already being processed.",
  });

  if (document.status === "PROCESSING") {
    if (!isStaleProcessing(document.updatedAt)) {
      return alreadyProcessing();
    }
    const reclaim = await prisma.document.updateMany({
      where: {
        id: document.id,
        caseId,
        status: "PROCESSING",
        updatedAt: { lt: new Date(Date.now() - STALE_PROCESSING_MS) },
      },
      data: { status: "PROCESSING", error: null },
    });
    if (reclaim.count === 0) {
      return alreadyProcessing();
    }
  } else {
    const claim = await prisma.document.updateMany({
      where: { id: document.id, caseId, status: { not: "PROCESSING" } },
      data: { status: "PROCESSING", error: null },
    });
    if (claim.count === 0) {
      return alreadyProcessing();
    }
  }

  const heartbeat = startProcessingHeartbeat(document.id);
  try {

  let buffer;
  try {
    buffer = await getObjectBuffer(document.objectKey);
  } catch {
    return persistFailure(document.id, {
      code: "STORAGE_READ_FAILED",
      message: "The stored file could not be read. Check storage configuration and retry.",
    });
  }

  const extraction = await extractText(buffer, document.mimeType, document.size);
  if (!extraction.success) {
    return persistFailure(document.id, {
      code: extraction.error,
      message: extraction.message,
    });
  }

  let structured = null;
  const info = extractStructuredInfo(document.id, extraction.text, document.id);
  if (info.success) {
    structured = info.extraction;
  }

  const updated = await prisma.document.update({
    where: { id: document.id },
    data: {
      status: "COMPLETED",
      extractedText: extraction.text,
      structured,
      aiSummary: null,
      error: null,
      processedAt: new Date(),
      failedAt: null,
      failureCount: 0,
    },
    select: { id: true, status: true, processedAt: true, extractedText: true, structured: true },
  });

  // Phase 4 auto-indexing: with embeddings configured, index the freshly
  // extracted text. Indexing failures are persisted on the document by the
  // indexing pipeline (FAILED + safe indexError) and must never fail the
  // extraction itself, which has already completed. Without a configured
  // provider the document simply remains NOT_INDEXED for manual indexing.
  if (isEmbeddingConfigured()) {
    try {
      await indexDocument(document.id);
    } catch {
      // Swallowed by design; see indexing.js failure persistence.
    }
  }

  return {
    ok: true,
    status: "COMPLETED",
    message: extraction.message,
    document: updated,
  };
  } finally {
    clearInterval(heartbeat);
  }
}

async function persistFailure(documentId, error) {
  await prisma.document.update({
    where: { id: documentId },
    data: {
      status: "FAILED",
      extractedText: null,
      aiSummary: null,
      structured: null,
      error,
      failedAt: new Date(),
      failureCount: { increment: 1 },
    },
  });
  return {
    ok: false,
    status: "FAILED",
    code: error.code,
    message: error.message,
  };
}
