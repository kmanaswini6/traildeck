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

  it("buckets by real client IP behind one proxy hop (trust proxy 1)", async () => {
    const app = express();
    app.set("trust proxy", 1);
    app.use(createRateLimiter(2));
    app.get("/limited", (req, res) => res.status(200).json({ ok: true }));

    const fromA = () => request(app).get("/limited").set("X-Forwarded-For", "203.0.113.10");
    expect((await fromA()).status).toBe(200);
    expect((await fromA()).status).toBe(200);
    expect((await fromA()).status).toBe(429);

    // A different real client IP has its own bucket.
    const fromB = await request(app).get("/limited").set("X-Forwarded-For", "198.51.100.7");
    expect(fromB.status).toBe(200);
  });
});
