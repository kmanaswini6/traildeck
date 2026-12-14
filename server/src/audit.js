import { prisma } from "./prisma.js";

// Append-only security audit logging (Phase 7).
//
// Integrity model (honest): rows are insert-only through application code —
// no update/delete endpoints or code paths exist, and ordinary users have
// no API access to this table at all. That is tamper-*resistance* through
// the app layer, NOT tamper-proofing: anyone with direct database
// credentials can still alter rows. Stronger guarantees (hash chaining,
// WORM storage, external shipping) are future work; see docs/security.md.
//
// Events carry actor/action/resource/timestamp/ip only — never passwords,
// tokens, document content, questions, or answers (metadata must stay
// free of sensitive payloads by construction at every call site).

export async function audit(req, { action, resourceType = null, resourceId = null, metadata = null }) {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: req?.userId ?? null,
        actorRole: req?.userRole ?? null,
        action,
        resourceType,
        resourceId: resourceId ? String(resourceId) : null,
        ip: req?.ip ? String(req.ip).slice(0, 64) : null,
        metadata,
      },
    });
  } catch {
    // Audit failure must never break the underlying operation.
  }
}

export async function auditEvent({ actorId = null, actorRole = null, ip = null, action, resourceType = null, resourceId = null, metadata = null }) {
  try {
    await prisma.auditLog.create({
      data: {
        actorId,
        actorRole,
        action,
        resourceType,
        resourceId: resourceId ? String(resourceId) : null,
        ip: ip ? String(ip).slice(0, 64) : null,
        metadata,
      },
    });
  } catch {
    // Best-effort by design.
  }
}
