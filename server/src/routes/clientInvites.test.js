import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn(), create: vi.fn() },
    client: { findFirst: vi.fn(), update: vi.fn() },
    clientInvite: { findUnique: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
    refreshToken: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const clientId = "11111111-1111-4111-8111-111111111111";
const inviteUrl = `/api/clients/${clientId}/invite`;

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.refreshToken.create.mockResolvedValue({});
  prisma.auditLog.create.mockResolvedValue({});
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: id === "lawyer-a" ? "LAWYER" : "CLIENT" })
  );
});

describe("POST /api/clients/:id/invite", () => {
  it("stores only the SHA-256 hash, revokes older unused invites, returns token once", async () => {
    prisma.client.findFirst.mockResolvedValue({ id: clientId, email: "ava@example.com", userId: null });
    const tx = {
      clientInvite: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn().mockResolvedValue({
          id: "invite-1",
          clientId,
          expiresAt: new Date("2999-01-01T00:00:00Z"),
          createdAt: new Date(),
        }),
      },
    };
    prisma.$transaction.mockImplementation(async (cb) => cb(tx));

    const res = await request(app).post(inviteUrl).set("Authorization", `Bearer ${lawyerToken}`);

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.token.length).toBeGreaterThanOrEqual(40);
    expect(res.body.acceptPath).toContain(res.body.token);
    // Revocation ran before creation inside the transaction.
    expect(tx.clientInvite.updateMany).toHaveBeenCalledTimes(1);
    const storedHash = tx.clientInvite.create.mock.calls[0][0].data.tokenHash;
    expect(storedHash).toBe(createHash("sha256").update(res.body.token).digest("hex"));
    expect(storedHash).not.toBe(res.body.token);
    expect(tx.clientInvite.create.mock.calls[0][0].data.lawyerId).toBe("lawyer-a");
  });

  it("409s when the client is already linked to a portal user", async () => {
    prisma.client.findFirst.mockResolvedValue({ id: clientId, email: "ava@example.com", userId: "user-9" });

    const res = await request(app).post(inviteUrl).set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 409, "CLIENT_ALREADY_LINKED");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("400s when the client has no email to invite", async () => {
    prisma.client.findFirst.mockResolvedValue({ id: clientId, email: null, userId: null });

    const res = await request(app).post(inviteUrl).set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 400, "VALIDATION_ERROR");
  });

  it("404s for another lawyer's client", async () => {
    prisma.client.findFirst.mockResolvedValue(null);

    const res = await request(app).post(inviteUrl).set("Authorization", `Bearer ${lawyerToken}`);

    expectErrorShape(res, 404, "NOT_FOUND");
  });
});

describe("POST /api/auth/accept-invite", () => {
  const future = new Date(Date.now() + 86400000);
  const inviteRow = {
    id: "invite-1",
    usedAt: null,
    expiresAt: future,
    client: { id: clientId, name: "Ava Client", email: "ava@example.com", userId: null },
  };

  function mockAcceptTx({ claimCount = 1, invite = inviteRow } = {}) {
    const tx = {
      clientInvite: {
        findUnique: vi.fn().mockResolvedValue(invite),
        updateMany: vi.fn().mockResolvedValue({ count: claimCount }),
      },
      user: {
        create: vi.fn().mockResolvedValue({
          id: "portal-user-1",
          name: "Ava Client",
          email: "ava@example.com",
          role: "CLIENT",
          createdAt: new Date(),
        }),
      },
      client: { update: vi.fn().mockResolvedValue({}) },
    };
    prisma.$transaction.mockImplementation(async (cb) => cb(tx));
    return tx;
  }

  it("creates a CLIENT user linked to the client and returns a JWT", async () => {
    const tx = mockAcceptTx();

    const res = await request(app)
      .post("/api/auth/accept-invite")
      .send({ token: "valid-token-value-123456", password: "new-password-1" });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("CLIENT");
    expect(typeof res.body.token).toBe("string");
    expect(tx.user.create.mock.calls[0][0].data.role).toBe("CLIENT");
    expect(tx.user.create.mock.calls[0][0].data.email).toBe("ava@example.com");
    expect(tx.client.update.mock.calls[0][0]).toMatchObject({
      where: { id: clientId },
      data: { userId: "portal-user-1" },
    });
    const payload = jwt.verify(res.body.token, TEST_SECRET);
    expect(payload.role).toBe("CLIENT");
  });

  it("returns the same generic 400 for used, expired, missing, and already-claimed tokens", async () => {
    const variants = [
      { ...inviteRow, usedAt: new Date() },
      { ...inviteRow, expiresAt: new Date(Date.now() - 1000) },
      null,
    ];
    for (const invite of variants) {
      vi.resetAllMocks();
      prisma.user.findUnique.mockResolvedValue({ id: "lawyer-a", role: "LAWYER" });
      mockAcceptTx({ invite });
      const res = await request(app)
        .post("/api/auth/accept-invite")
        .send({ token: "some-token-value-123456", password: "new-password-1" });
      expectErrorShape(res, 400, "INVALID_INVITE");
    }

    vi.resetAllMocks();
    prisma.user.findUnique.mockResolvedValue({ id: "lawyer-a", role: "LAWYER" });
    mockAcceptTx({ claimCount: 0 });
    const raceLost = await request(app)
      .post("/api/auth/accept-invite")
      .send({ token: "some-token-value-123456", password: "new-password-1" });
    expectErrorShape(raceLost, 400, "INVALID_INVITE");
  });

  it("validates password rules before touching the invite", async () => {
    const res = await request(app)
      .post("/api/auth/accept-invite")
      .send({ token: "some-token-value-123456", password: "short" });

    expectErrorShape(res, 400, "VALIDATION_ERROR");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
