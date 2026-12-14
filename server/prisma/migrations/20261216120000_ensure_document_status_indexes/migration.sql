-- Forward-only deployment fix (Phase 4.1). Do not edit prior migrations:
-- all four earlier migrations are recorded as applied in the development
-- database with checksums matching their files on disk.
--
-- Migration 20261215143000 created Document_status_idx and
-- Document_caseId_status_idx; migration 20261211192942 then dropped them.
-- In the development database they were applied in that order (create,
-- then drop), so the indexes currently do not exist there, while the
-- Phase 3 search/status filtering is designed to use them.
--
-- This migration recreates both indexes idempotently and matches the
-- @@index declarations now present in schema.prisma. IF NOT EXISTS keeps
-- it safe on any database where the indexes already exist.
--
-- Note for fresh databases: replaying the migration chain in timestamp
-- order still fails at 20261211192942 (DROP INDEX runs before the indexes
-- are created by 20261215143000). Fresh production databases must be
-- provisioned from a generated baseline and have every migration marked
-- applied, as documented in docs/deployment.md. Existing databases apply
-- this migration normally with `prisma migrate deploy`.

CREATE INDEX IF NOT EXISTS "Document_status_idx" ON "Document"("status");
CREATE INDEX IF NOT EXISTS "Document_caseId_status_idx" ON "Document"("caseId", "status");
