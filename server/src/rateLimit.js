import { rateLimit } from "express-rate-limit";
import { sendError } from "./errors.js";

export function createRateLimiter(limit = 100) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (req, res) => {
      sendError(res, 429, "RATE_LIMITED", "Too many requests. Please try again later.");
    },
  });
}

// Separate buckets for credential attempts, storage-signing operations, and
// higher-cost document/AI work.
export const authRateLimiter = createRateLimiter();
export const storageWriteRateLimiter = createRateLimiter();
export const processingRateLimiter = createRateLimiter(60);
export const aiRateLimiter = createRateLimiter(30);
export const searchRateLimiter = createRateLimiter(120);
// Public invite acceptance is a credential-like surface: much stricter.
export const acceptInviteRateLimiter = createRateLimiter(10);
export const clientUploadRateLimiter = createRateLimiter(30);
