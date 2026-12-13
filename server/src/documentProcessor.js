import { prisma } from "./prisma.js";
import { extractText } from "./extraction.js";
import { extractStructuredInfo } from "./extraction/info.js";
import { getObjectBuffer } from "./storage.js";

// Shared document-processing routine. Runs text extraction and the heuristic
// structured pass, persists every outcome, and never leaves a document stuck
// in PROCESSING without an error record.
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
    },
  });

  if (!document) {
    return { ok: false, code: "NOT_FOUND", message: "Document not found." };
  }

  // Duplicate-processing protection: one active run per document. The initial
  // read is only a fast path; the conditional update below is the atomic guard
  // so two concurrent requests cannot both start processing.
  if (document.status === "PROCESSING") {
    return {
      ok: false,
      code: "ALREADY_PROCESSING",
      message: "This document is already being processed.",
    };
  }

  const claim = await prisma.document.updateMany({
    where: { id: document.id, caseId, status: { not: "PROCESSING" } },
    data: { status: "PROCESSING", error: null },
  });
  if (claim.count === 0) {
    return {
      ok: false,
      code: "ALREADY_PROCESSING",
      message: "This document is already being processed.",
    };
  }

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

  return {
    ok: true,
    status: "COMPLETED",
    message: extraction.message,
    document: updated,
  };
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
