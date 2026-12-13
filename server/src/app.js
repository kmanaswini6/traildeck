import express from "express";
import cors from "cors";
import helmet from "helmet";
import { sendError } from "./errors.js";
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

// The app is exported without listening so Supertest can test it in-process.
export const app = express();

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

app.use("/api/auth", authRouter);
app.use("/api/clients", clientsRouter);
app.use("/api/cases", casesRouter);
app.use("/api/documents", documentSearchRouter);
app.use("/api/cases/:caseId/documents", documentsRouter);
app.use("/api/cases/:caseId/documents", documentProcessingRouter);
app.use("/api/cases/:caseId/documents", aiSummariesRouter);
app.use("/api/cases/:caseId/documents", infoExtractionRouter);
app.use("/api/cases/:caseId/documents", documentIntelligenceRouter);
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
  if (err?.code === "STORAGE_NOT_CONFIGURED") {
    return sendError(res, 503, "STORAGE_NOT_CONFIGURED", "Document storage is not configured.");
  }
  sendError(res, 500, "INTERNAL_ERROR", "Something went wrong.");
});
