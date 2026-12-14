import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";
process.env.JWT_EXPIRES_IN = "15m";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn(), create: vi.fn() },
    client: { create: vi.fn(), findFirst: vi.fn() },
    refreshToken: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import request from "supertest";
import bcryptjs from "bcryptjs";
import { app } from "../app.js";
import { prisma } from "../prisma.js";

const PASSWORD = "correct-password-1";
const HASH = bcryptjs.hashSync(PASSWORD, 10);
const baseUser = {
  id: "user-1",
  name: "Ava Lawyer",
  email: "ava@example.com",
  passwordHash: HASH,
  role: "LAWYER",
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
};

function cookieHeader(res) {
  return (res.headers["set-cookie"] || []).map((c) => c.split(";")[0]).join("; ");
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockResolvedValue(baseUser);
  prisma.refreshToken.create.mockResolvedValue({});
  prisma.auditLog.create.mockResolvedValue({});
});

describe("cookie sessions", () => {
  it("login sets HttpOnly access+refresh cookies and keeps body token compat", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "ava@example.com", password: PASSWORD });

    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe("string");
    const cookies = res.headers["set-cookie"].join("\n");
    expect(cookies).toContain("access_token=");
    expect(cookies).toContain("refresh_token=");
    expect(cookies).toContain("HttpOnly");
    // Refresh token stored hashed only: create received a 64-hex hash.
    const storedHash = prisma.refreshToken.create.mock.calls[0][0].data.tokenHash;
    expect(storedHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rotates refresh tokens atomically and rejects replay with family revocation", async () => {
    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "ava@example.com", password: PASSWORD });
    const cookie = cookieHeader(loginRes);

    prisma.refreshToken.findUnique.mockResolvedValue({
      id: "rt-1",
      userId: "user-1",
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      user: baseUser,
    });
    prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
    prisma.refreshToken.findMany.mockResolvedValue([{ id: "rt-2" }]);
    prisma.refreshToken.update.mockResolvedValue({});

    const refreshed = await request(app).post("/api/auth/refresh").set("Cookie", cookie);
    expect(refreshed.status).toBe(200);
    expect(typeof refreshed.body.token).toBe("string");

    // Replay: token now reported revoked -> whole family revoked.
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: "rt-1",
      userId: "user-1",
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000),
      user: baseUser,
    });
    const replay = await request(app).post("/api/auth/refresh").set("Cookie", cookie);
    expect(replay.status).toBe(401);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: "user-1" }) })
    );
  });

  it("requires the CSRF header for cookie-authenticated mutations", async () => {
    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "ava@example.com", password: PASSWORD });
    const cookie = cookieHeader(loginRes);
    prisma.client.create.mockResolvedValue({ id: "c1", name: "New", email: null, phone: null, createdAt: new Date(), updatedAt: new Date() });

    const blocked = await request(app)
      .post("/api/clients")
      .set("Cookie", cookie)
      .send({ name: "New Client" });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("CSRF_FAILED");

    const allowed = await request(app)
      .post("/api/clients")
      .set("Cookie", cookie)
      .set("x-csrf-protection", "1")
      .send({ name: "New Client" });
    expect(allowed.status).toBe(201);
  });

  it("logout revokes the presented refresh token and clears cookies", async () => {
    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "ava@example.com", password: PASSWORD });
    const cookie = cookieHeader(loginRes);
    prisma.refreshToken.findUnique.mockResolvedValue({ id: "rt-1", userId: "user-1", revokedAt: null });
    prisma.refreshToken.update.mockResolvedValue({});

    const res = await request(app).post("/api/auth/logout").set("Cookie", cookie);
    expect(res.status).toBe(204);
    expect(prisma.refreshToken.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "rt-1" } })
    );
    expect((res.headers["set-cookie"] || []).join("\n")).toContain("access_token=");
  });
});
