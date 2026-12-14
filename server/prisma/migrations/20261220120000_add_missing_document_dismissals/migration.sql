-- Phase 5.3: potentially-missing-document acknowledgements (forward-only).
-- Sorts after 20261219120000_add_hearings. A dismissal records that the
-- lawyer acknowledged one inferred expectation for a case; it never
-- affects the underlying documents. Cascades with the case because a
-- dismissal is meaningless without it.

-- CreateTable
CREATE TABLE "MissingDocumentDismissal" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "lawyerId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MissingDocumentDismissal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MissingDocumentDismissal_caseId_category_key" ON "MissingDocumentDismissal"("caseId", "category");

-- CreateIndex
CREATE INDEX "MissingDocumentDismissal_lawyerId_caseId_idx" ON "MissingDocumentDismissal"("lawyerId", "caseId");

-- AddForeignKey
ALTER TABLE "MissingDocumentDismissal" ADD CONSTRAINT "MissingDocumentDismissal_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "Case"("id") ON DELETE CASCADE ON UPDATE CASCADE;
