// Minimal error responder. Every failure uses the project shape:
// { "error": { "code": string, "message": string, "details": [] } }
export function sendError(res, status, code, message, details = []) {
  return res.status(status).json({ error: { code, message, details } });
}

// PostgreSQL reports an ON DELETE RESTRICT violation as SQLSTATE 23001, not
// 23503. Prisma 6.19 only maps 23503 to P2003, so a real RESTRICT failure
// arrives as PrismaClientUnknownRequestError with the PostgresError embedded
// in its message. Match only those database signatures so unrelated failures
// still become a generic 500.
export function isForeignKeyRestrictViolation(err) {
  if (err?.code === "P2003") return true;
  const message = typeof err?.message === "string" ? err.message : "";
  return (
    /PostgresError \{ code: "(?:23001|23503)"/.test(message) ||
    /violates (?:RESTRICT setting of )?foreign key constraint/.test(message)
  );
}

// Maps a Zod error to details entries. Only field + message; never echoes
// submitted values.
export function validationDetails(zodError) {
  return zodError.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));
}
