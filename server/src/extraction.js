import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PDFParse } from "pdf-parse";

// Maximum file size for extraction (same as the upload limit).
export const MAX_EXTRACTION_SIZE = 10 * 1024 * 1024; // 10 MB

// Extraction currently supports the formats we can read server-side without
// OCR: PDF (embedded text layer) and plain text. Other allowed upload types
// (DOC/DOCX/images) are stored but reported as unsupported for extraction.
export const SUPPORTED_MIME_TYPES = ["application/pdf", "text/plain"];

async function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) return Buffer.from(input);
  if (typeof input === "string") return readFile(input);
  throw new TypeError("extractText expects a Buffer, Uint8Array, or file path.");
}

/**
 * Extract text from a document buffer or file path.
 * Never throws for expected conditions; returns a typed error result.
 */
export async function extractText(input, mimeType, fileSize) {
  if (typeof fileSize === "number" && fileSize > MAX_EXTRACTION_SIZE) {
    return {
      success: false,
      error: "FILE_TOO_LARGE",
      message: "File size exceeds the 10 MB extraction limit.",
    };
  }

  const lowerMime = String(mimeType || "").toLowerCase();

  try {
    const buffer = await toBuffer(input);
    if (buffer.length === 0) {
      return {
        success: false,
        error: "EMPTY_FILE",
        message: "The document is empty.",
      };
    }
    if (buffer.length > MAX_EXTRACTION_SIZE) {
      return {
        success: false,
        error: "FILE_TOO_LARGE",
        message: "File size exceeds the 10 MB extraction limit.",
      };
    }

    if (lowerMime === "application/pdf" || lowerMime === "application/x-pdf") {
      return await extractFromPdf(buffer);
    }
    if (lowerMime === "text/plain") {
      return await extractFromTxt(buffer);
    }
    return {
      success: false,
      error: "UNSUPPORTED_FORMAT",
      message: `Text extraction is not available for ${mimeType || "this file type"}. Supported extraction formats are PDF and TXT.`,
    };
  } catch (err) {
    return {
      success: false,
      error: "EXTRACTION_FAILED",
      message:
        "The document could not be read. It may be corrupted or password-protected.",
    };
  }
}

async function extractFromPdf(buffer) {
  const parser = new PDFParse({ data: buffer });
  let text = "";
  try {
    const result = await parser.getText();
    text = result?.text || "";
  } finally {
    if (typeof parser.destroy === "function") {
      await parser.destroy().catch(() => {});
    }
  }

  if (!text.trim()) {
    return {
      success: false,
      error: "NO_TEXT_FOUND",
      message:
        "The PDF contains no extractable text. This may be a scanned document that requires OCR, which TrailDeck does not support yet.",
    };
  }

  // pdf-parse appends page markers such as "-- 1 of 1 --"; they are not
  // document content. Strip them before deciding whether real text exists.
  const cleaned = text
    .replace(/--\s*\d+\s+of\s+\d+\s*--/g, "")
    .replace(/\f/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!cleaned) {
    return {
      success: false,
      error: "NO_TEXT_FOUND",
      message:
        "The PDF contains no extractable text. This may be a scanned document that requires OCR, which TrailDeck does not support yet.",
    };
  }

  return {
    success: true,
    text: cleaned,
    message: "PDF text extracted successfully.",
  };
}

async function extractFromTxt(buffer) {
  const text = buffer.toString("utf-8");
  if (!text.trim()) {
    return {
      success: false,
      error: "NO_TEXT_FOUND",
      message: "The TXT document is empty.",
    };
  }
  return {
    success: true,
    text,
    message: "TXT text extracted successfully.",
  };
}

// Best-effort heuristic for reporting an image-only/scanned PDF.
export function isLikelyScanned(text) {
  if (!text || text.trim().length < 20) return true;
  const words = text.match(/\b[a-zA-Z]{4,}\b/g) || [];
  const ratio = words.length / Math.max(text.split(/\s+/).length, 1);
  return ratio < 0.3;
}

export function formatExtractionResult(result) {
  if (!result.success) {
    return {
      extractedText: null,
      error: result.error,
      failureCount: 1,
    };
  }
  return {
    extractedText: result.text,
    error: null,
    failureCount: 0,
  };
}

export function createProcessingStatus() {
  return {
    status: "PENDING",
    extractedText: null,
    aiSummary: null,
    structured: null,
    error: null,
    processedAt: null,
    failedAt: null,
    failureCount: 0,
    updatedAt: new Date(),
  };
}

// Kept for callers that only arrange processing metadata.
export const DOCUMENT_PROCESSING_STATUSES = [
  "PENDING",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
];
