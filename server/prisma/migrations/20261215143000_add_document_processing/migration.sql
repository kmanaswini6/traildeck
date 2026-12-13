-- Add Phase 3 processing status columns to Document table
-- This migration is additive and preserves existing data.

-- Add processing status and intelligence fields
ALTER TABLE "Document" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'PENDING';
ALTER TABLE "Document" ADD COLUMN "extractedText" JSONB;
ALTER TABLE "Document" ADD COLUMN "aiSummary" JSONB;
ALTER TABLE "Document" ADD COLUMN "structured" JSONB;
ALTER TABLE "Document" ADD COLUMN "error" JSONB;
ALTER TABLE "Document" ADD COLUMN "processedAt" TIMESTAMP(3);
ALTER TABLE "Document" ADD COLUMN "failedAt" TIMESTAMP(3);
ALTER TABLE "Document" ADD COLUMN "failureCount" INTEGER NOT NULL DEFAULT 0;

-- Add index for status filtering
CREATE INDEX "Document_status_idx" ON "Document"("status");
CREATE INDEX "Document_caseId_status_idx" ON "Document"("caseId", "status");

-- Add comments
COMMENT ON COLUMN "Document"."status" IS 'Processing status: PENDING, PROCESSING, COMPLETED, FAILED';
COMMENT ON COLUMN "Document"."extractedText" IS 'Extracted text from document processing, stored as JSONB';
COMMENT ON COLUMN "Document"."aiSummary" IS 'AI-generated summary, stored as JSONB';
COMMENT ON COLUMN "Document"."structured" IS 'Structured information extraction, stored as JSONB';
COMMENT ON COLUMN "Document"."error" IS 'Processing error details, stored as JSONB';
COMMENT ON COLUMN "Document"."processedAt" IS 'Timestamp when processing completed';
COMMENT ON COLUMN "Document"."failedAt" IS 'Timestamp when processing failed';
COMMENT ON COLUMN "Document"."failureCount" IS 'Number of processing failures, incremented on each failure';
