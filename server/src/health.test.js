import { beforeEach, describe, expect, it, vi } from "vitest";

// Fake secret for tests only. Never the real .env value.
process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("./prisma.js", () => ({
  prisma: { $queryRaw: vi.fn() },
}));

import request from "supertest";
import { app } from "./app.js";
import { prisma } from "./prisma.js";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /health (liveness)", () => {
  it("returns 200 without touching the database", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});

describe("GET /ready (readiness)", () => {
  it("returns 200 when the database answers", async () => {
    prisma.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);

    const res = await request(app).get("/ready");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ready" });
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
  });

  it("returns 503 in the standard error shape when the database fails", async () => {
    prisma.$queryRaw.mockRejectedValue(new Error("connection refused"));

    const res = await request(app).get("/ready");

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("NOT_READY");
    expect(typeof res.body.error.message).toBe("string");
    expect(Array.isArray(res.body.error.details)).toBe(true);
    // The underlying database error must never leak to the client.
    expect(JSON.stringify(res.body)).not.toContain("connection refused");
  });
});

describe("proxy handling", () => {
  it("trusts exactly one proxy hop so rate-limit buckets see the real client IP", () => {
    expect(app.get("trust proxy")).toBe(1);
  });
});
