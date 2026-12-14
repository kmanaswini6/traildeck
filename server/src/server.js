import dotenv from "dotenv";
import { app } from "./app.js";
import { getJwtSecret } from "./auth.js";
import { prisma } from "./prisma.js";

dotenv.config();

// Fail fast at startup when the signing secret is missing. No fallback.
getJwtSecret();

// Production env validation: variables are listed by NAME only (never
// values). Missing CORS/storage config would silently degrade the
// deployment, so production refuses to boot without them. GEMINI_API_KEY
// and virus-scanner settings only warn — those features fail safe at
// request time instead (see docs/security.md).
if (process.env.NODE_ENV === "production") {
  const required = [
    "DATABASE_URL",
    "DIRECT_URL",
    "CLIENT_URL",
    "NEON_STORAGE_ENDPOINT",
    "NEON_STORAGE_REGION",
    "NEON_STORAGE_BUCKET",
    "NEON_STORAGE_ACCESS_KEY_ID",
    "NEON_STORAGE_SECRET_ACCESS_KEY",
  ];
  const missing = required.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    console.error(`Missing required production environment variables: ${missing.join(", ")}`);
    process.exit(1);
  }
  const optionalWarnings = ["GEMINI_API_KEY", "VIRUS_SCANNER_ENABLED"].filter(
    (name) => !process.env[name]?.trim()
  );
  if (optionalWarnings.length > 0) {
    console.error(
      `Warning: ${optionalWarnings.join(", ")} not set — dependent features will fail safe (503) until configured.`
    );
  }
}

const port = process.env.PORT || 5000;
const server = app.listen(port, () => {
  console.log(`TrailDeck server listening on port ${port}`);
});

// Graceful shutdown for platform deploys (Render sends SIGTERM): stop taking
// new requests, finish in-flight ones, then release database connections.
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; shutting down gracefully.`);

  const forceExit = setTimeout(() => {
    console.error("Graceful shutdown timed out; forcing exit.");
    process.exit(1);
  }, 10000);
  forceExit.unref();

  server.close(async () => {
    try {
      await prisma.$disconnect();
    } finally {
      process.exit(0);
    }
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
