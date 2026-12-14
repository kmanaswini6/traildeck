import { randomUUID } from "node:crypto";
import { prisma } from "./prisma.js";
import { chunkText } from "./chunking.js";
import {
  createEmbeddingProvider,
  EmbeddingError,
  EMBEDDING_DIM,
  isEmbeddingConfigured,
} from "./ai/embeddings.js";

// Phase 4 document indexing pipeline.
//
// Lifecycle: a COMPLETED document's extracted text is chunked, every chunk
// is embedded, and only then — inside one transaction — old chunks are
// deleted, new chunks are inserted, and the document flips to INDEXED. Any
// failure before or during that transaction leaves the previous chunks
// untouched (no partial indexes) and records a safe { code, message } in
// indexError with status FAILED.
//
// Concurrency: indexing starts with an atomic conditional update
// (updateMany on indexStatus != INDEXING). Exactly one caller wins; others
// get INDEXING_IN_PROGRESS. Re-indexing an INDEXED document goes through
// the same claim and fully replaces its chunks in the transaction.
//
// Ownership: callers (routes) verify case ownership before invoking this;
// the denormalized lawyerId/caseId stamped on chunks are read here from the
// document's own case relation, never from request input.
//
// Failure caveat for retrieval (Task 4.5): a FAILED re-index retains the
// previously indexed chunks. Retrieval must therefore only search chunks
// whose document is INDEXED.

export class IndexingError extends Error {
  constructor(code, message, httpStatus) {
    super(message);
    this.name = "IndexingError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export { isEmbeddingConfigured };

function textFromDocument(document) {
  const raw = document?.extractedText;
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object" && typeof raw.text === "string") return raw.text;
  return "";
}

function toVectorLiteral(values) {
  for (const value of values) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new IndexingError(
        "EMBEDDING_VALIDATION_ERROR",
        "Embedding validation failed before indexing.",
        502
      );
    }
  }
  return `[${values.map((value) => String(value)).join(",")}]`;
}

const SAFE_FAILURE_MESSAGES = {
  EMBEDDING_NOT_CONFIGURED: "Embeddings are not configured on the server.",
  EMBEDDING_RATE_LIMITED: "The embedding provider rate limit was reached. Try again shortly.",
  EMBEDDING_TIMEOUT: "The embedding provider did not respond in time.",
  EMBEDDING_VALIDATION_ERROR: "The embedding provider returned invalid data.",
  EMBEDDING_PROVIDER_ERROR: "The embedding provider request failed.",
  NO_CHUNKABLE_TEXT: "The document has no extractable text to index.",
  INDEXING_FAILED: "Document indexing failed.",
};

async function persistIndexingFailure(documentId, code) {
  const message = SAFE_FAILURE_MESSAGES[code] ?? SAFE_FAILURE_MESSAGES.INDEXING_FAILED;
  try {
    await prisma.document.updateMany({
      where: { id: documentId, indexStatus: "INDEXING" },
      data: { indexStatus: "FAILED", indexedAt: null, indexError: { code, message } },
    });
  } catch {
    // Best-effort: the original failure is what the caller must see. A
    // document left in INDEXING is recoverable by re-claiming only after
    // manual correction, and the claim guard prevents duplicate work.
  }
  return { code, message };
}

export async function indexDocument(documentId) {
  const document = await prisma.document.findFirst({
    where: { id: documentId },
    select: {
      id: true,
      caseId: true,
      status: true,
      extractedText: true,
      case: { select: { lawyerId: true } },
    },
  });

  if (!document) {
    throw new IndexingError("NOT_FOUND", "Document not found.", 404);
  }

  const text = textFromDocument(document);
  if (document.status !== "COMPLETED" || !text.trim()) {
    throw new IndexingError(
      "DOCUMENT_NOT_PROCESSED",
      "Process the document before indexing it.",
      409
    );
  }

  const provider = createEmbeddingProvider();
  if (!provider.configured) {
    // Deliberately no claim: an unconfigured deployment leaves the document
    // NOT_INDEXED/INDEXED as-is rather than recording a spurious failure.
    throw new IndexingError(
      "EMBEDDING_NOT_CONFIGURED",
      SAFE_FAILURE_MESSAGES.EMBEDDING_NOT_CONFIGURED,
      503
    );
  }

  const claim = await prisma.document.updateMany({
    where: { id: documentId, indexStatus: { in: ["NOT_INDEXED", "FAILED", "INDEXED"] } },
    data: { indexStatus: "INDEXING", indexError: null },
  });
  if (claim.count === 0) {
    throw new IndexingError(
      "INDEXING_IN_PROGRESS",
      "This document is already being indexed.",
      409
    );
  }

  try {
    const chunks = chunkText(text);
    if (chunks.length === 0) {
      throw new IndexingError(
        "NO_CHUNKABLE_TEXT",
        SAFE_FAILURE_MESSAGES.NO_CHUNKABLE_TEXT,
        409
      );
    }

    // All embeddings are generated before anything is replaced.
    const vectors = await provider.embedDocuments(chunks.map((chunk) => chunk.text));
    const literals = vectors.map((vector) => {
      if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIM) {
        throw new IndexingError(
          "EMBEDDING_VALIDATION_ERROR",
          SAFE_FAILURE_MESSAGES.EMBEDDING_VALIDATION_ERROR,
          502
        );
      }
      return toVectorLiteral(vector);
    });

    const indexedAt = new Date();
    const lawyerId = document.case.lawyerId;

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        DELETE FROM "DocumentChunk" WHERE "documentId" = ${documentId}
      `;
      for (let i = 0; i < chunks.length; i += 1) {
        await tx.$executeRaw`
          INSERT INTO "DocumentChunk"
            ("id", "documentId", "caseId", "lawyerId", "chunkIndex", "content", "page", "embedding", "embeddingModel")
          VALUES (
            ${randomUUID()}, ${documentId}, ${document.caseId}, ${lawyerId}, ${i},
            ${chunks[i].text}, ${chunks[i].page}, ${literals[i]}::vector, ${provider.model}
          )
        `;
      }
      await tx.document.update({
        where: { id: documentId },
        data: { indexStatus: "INDEXED", indexedAt, indexError: null },
      });
    });

    return { documentId, chunkCount: chunks.length, indexedAt };
  } catch (err) {
    const code =
      err instanceof EmbeddingError || err instanceof IndexingError
        ? err.code
        : "INDEXING_FAILED";
    const { message } = await persistIndexingFailure(documentId, code);
    if (err instanceof EmbeddingError || err instanceof IndexingError) {
      throw new IndexingError(code, message, err.httpStatus ?? 502);
    }
    throw new IndexingError(code, message, 500);
  }
}
