-- Phase 4.3: pgvector semantic-search schema (forward-only; no prior
-- migration is modified). Sorts after 20261216120000_ensure_document_status_indexes.
--
-- Adds:
--   * the `vector` extension (idempotent),
--   * DocumentIndexStatus enum + Document.indexStatus/indexedAt/indexError,
--   * the DocumentChunk table with 768-dimensional embeddings.
--
-- Prisma compatibility: `embedding` is Unsupported("vector(768)") in
-- schema.prisma, so Prisma's typed client never reads/writes it. Later
-- tasks perform inserts/nearest-neighbor queries with parameterized raw
-- SQL (`$n::vector` casts), as prototyped in server/scripts/spike-embeddings.js.
-- No ANN (hnsw/ivfflat) index in this migration by decision; sequential
-- scan is acceptable until the search task measures otherwise.

CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "DocumentIndexStatus" AS ENUM ('NOT_INDEXED', 'INDEXING', 'INDEXED', 'FAILED');

-- AlterTable: indexing state for semantic search. Existing rows default
-- to NOT_INDEXED; indexedAt/indexError start empty.
ALTER TABLE "Document"
  ADD COLUMN     "indexStatus" "DocumentIndexStatus" NOT NULL DEFAULT 'NOT_INDEXED',
  ADD COLUMN     "indexedAt" TIMESTAMP(3),
  ADD COLUMN     "indexError" JSONB;

-- CreateTable
CREATE TABLE "DocumentChunk" (
    "id"             TEXT NOT NULL,
    "documentId"     TEXT NOT NULL,
    "caseId"         TEXT NOT NULL,
    "lawyerId"       TEXT NOT NULL,
    "chunkIndex"     INTEGER NOT NULL,
    "content"        TEXT NOT NULL,
    "page"           INTEGER,
    "embedding"      vector(768) NOT NULL,
    "embeddingModel" TEXT NOT NULL,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChunk_documentId_chunkIndex_key" ON "DocumentChunk"("documentId", "chunkIndex");

-- CreateIndex
CREATE INDEX "DocumentChunk_lawyerId_caseId_idx" ON "DocumentChunk"("lawyerId", "caseId");

-- CreateIndex
CREATE INDEX "DocumentChunk_documentId_idx" ON "DocumentChunk"("documentId");

-- AddForeignKey
ALTER TABLE "DocumentChunk" ADD CONSTRAINT "DocumentChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
