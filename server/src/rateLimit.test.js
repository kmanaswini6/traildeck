import { describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { createRateLimiter } from "./rateLimit.js";

describe("endpoint rate limiting", () => {
  it("returns the standard 429 response after the configured limit", async () => {
    const app = express();
    app.use(createRateLimiter(2));
    app.get("/limited", (req, res) => res.status(200).json({ ok: true }));

    expect((await request(app).get("/limited")).status).toBe(200);
    expect((await request(app).get("/limited")).status).toBe(200);
    const limited = await request(app).get("/limited");
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Please try again later.",
        details: [],
      },
    });
  });
});
