import express from "express";
import cors from "cors";
import helmet from "helmet";
import { sendError } from "./errors.js";
import { prisma } from "./prisma.js";
import authRouter from "./routes/auth.js";
import clientsRouter from "./routes/clients.js";
import casesRouter from "./routes/cases.js";
import documentsRouter from "./routes/documents.js";
import documentSearchRouter from "./routes/documentSearch.js";
import documentProcessingRouter from "./routes/documentProcessing.js";
import aiSummariesRouter from "./routes/aiSummaries.js";
import infoExtractionRouter from "./routes/infoExtraction.js";
import caseIntelligenceRouter from "./routes/caseIntelligence.js";
import documentIntelligenceRouter from "./routes/documentIntelligence.js";
import documentIndexingRouter from "./routes/documentIndexing.js";
import caseQuestionsRouter from "./routes/caseQuestions.js";
import semanticSearchRouter from "./routes/semanticSearch.js";
import hearingsRouter from "./routes/hearings.js";
import caseTimelineRouter from "./routes/caseTimeline.js";
import dashboardRouter from "./routes/dashboard.js";
import missingDocumentsRouter from "./routes/missingDocuments.js";
import caseReportRouter from "./routes/caseReport.js";
import portalRouter from "./routes/portal.js";
import tasksRouter from "./routes/tasks.js";
import documentRequestsRouter from "./routes/documentRequests.js";

// The app is exported without listening so Supertest can test it in-process.
export const app = express();

// Behind Render's load balancer there is exactly one proxy hop. Trusting it
// makes Express derive req.ip from X-Forwarded-For, which the per-route
// express-rate-limit buckets depend on. Without this every user shares the
// proxy's bucket (and express-rate-limit v8 may reject the request).
app.set("trust proxy", 1);

// Security headers (including removing X-Powered-By) for every API response.
app.use(helmet());

// Sensitive API payloads and short-lived presigned URLs must not be cached by
// browsers or intermediary proxies.
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// CORS: only the configured frontend origin (CLIENT_URL) may call the API.
// The origin is read lazily per request, because server.js loads dotenv after
// this module is imported and evaluated. Requests without an Origin header
// (curl, Supertest, same-origin) are allowed. cors() also answers preflight
// OPTIONS requests before they reach the routers.
app.use(
  cors({
    // Credentials (HttpOnly session cookies) only ever reflected for the
    // single configured origin below — never a wildcard.
    credentials: true,
    origin: (origin, callback) => {
      const allowed = process.env.CLIENT_URL;
      if (!origin || (allowed && origin === allowed)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  })
);

app.use(express.json());

// Liveness probe for the platform health check (e.g. Render). Deliberately
// does not touch the database: a database blip must not make the platform
// restart-loop the process.
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// Readiness probe for manual/deployment smoke checks. Confirms the database
// answers a trivial query quickly; failures use the standard error shape.
app.get("/ready", async (req, res) => {
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((resolve, reject) =>
        setTimeout(() => reject(new Error("Readiness check timed out.")), 3000)
      ),
    ]);
    res.json({ status: "ready" });
  } catch {
    sendError(res, 503, "NOT_READY", "Database is not ready.");
  }
});

app.use("/api/auth", authRouter);
app.use("/api/clients", clientsRouter);
app.use("/api/cases", casesRouter);
app.use("/api/documents", documentSearchRouter);
app.use("/api/documents", semanticSearchRouter);
app.use("/api/cases/:caseId/documents", documentsRouter);
app.use("/api/cases/:caseId/documents", documentProcessingRouter);
app.use("/api/cases/:caseId/documents", aiSummariesRouter);
app.use("/api/cases/:caseId/documents", infoExtractionRouter);
app.use("/api/cases/:caseId/documents", documentIntelligenceRouter);
app.use("/api/cases/:caseId/documents", documentIndexingRouter);
app.use("/api/cases/:caseId", caseQuestionsRouter);
app.use("/api/cases/:caseId/hearings", hearingsRouter);
app.use("/api/cases/:caseId/timeline", caseTimelineRouter);
app.use("/api/cases/:caseId", missingDocumentsRouter);
app.use("/api/cases/:caseId", caseReportRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/portal", portalRouter);
app.use("/api/tasks", tasksRouter);
app.use("/api/cases/:caseId/requests", documentRequestsRouter);
app.use("/api/cases/:caseId/intelligence", caseIntelligenceRouter);

app.use((req, res) => {
  sendError(res, 404, "NOT_FOUND", "Route not found.");
});

// Central error handler: malformed JSON bodies become a 400 in the standard
// shape; unexpected failures become a generic 500 with no stack trace and
// no database error text.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err?.type === "entity.parse.failed") {
    return sendError(res, 400, "VALIDATION_ERROR", "Invalid JSON body.");
  }
  if (err?.type === "entity.too.large") {
    return sendError(res, 413, "PAYLOAD_TOO_LARGE", "Request body is too large.");
  }
  if (err?.code === "STORAGE_NOT_CONFIGURED") {
    return sendError(res, 503, "STORAGE_NOT_CONFIGURED", "Document storage is not configured.");
  }
  sendError(res, 500, "INTERNAL_ERROR", "Something went wrong.");
});
