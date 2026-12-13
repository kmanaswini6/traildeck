import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./prisma.js", () => ({
  prisma: { user: { findUnique: vi.fn() } },
}));

import { requireRole } from "./auth.js";
import { prisma } from "./prisma.js";

function mockRes() {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("requireRole", () => {
  it("returns 401 UNAUTHENTICATED when no user is attached", async () => {
    const res = mockRes();
    const next = vi.fn();

    await requireRole("LAWYER")({}, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: { code: "UNAUTHENTICATED", message: "Authentication required.", details: [] },
    });
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 403 FORBIDDEN for a disallowed token role without a database call", async () => {
    const res = mockRes();
    const next = vi.fn();

    await requireRole("LAWYER")({ userId: "user-9", userRole: "CLIENT" }, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("calls next for an allowed role after confirming the current database role", async () => {
    const res = mockRes();
    const next = vi.fn();
    prisma.user.findUnique.mockResolvedValue({ id: "user-1", role: "LAWYER" });

    await requireRole("LAWYER")({ userId: "user-1", userRole: "LAWYER" }, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: "user-1" },
      select: { id: true, role: true },
    });
  });

  it("accepts any of several allowed roles", async () => {
    const res = mockRes();
    const next = vi.fn();
    prisma.user.findUnique.mockResolvedValue({ id: "user-2", role: "ADMIN" });

    await requireRole("LAWYER", "ADMIN")({ userId: "user-2", userRole: "ADMIN" }, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it("returns 401 when the token user has been deleted", async () => {
    const res = mockRes();
    const next = vi.fn();
    prisma.user.findUnique.mockResolvedValue(null);

    await requireRole("LAWYER")({ userId: "deleted-user", userRole: "LAWYER" }, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 403 when the token role is stale and the user was demoted", async () => {
    const res = mockRes();
    const next = vi.fn();
    prisma.user.findUnique.mockResolvedValue({ id: "user-1", role: "CLIENT" });

    await requireRole("LAWYER")({ userId: "user-1", userRole: "LAWYER" }, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("passes database failures to the central error handler", async () => {
    const res = mockRes();
    const next = vi.fn();
    const error = new Error("database unavailable");
    prisma.user.findUnique.mockRejectedValue(error);

    await requireRole("LAWYER")({ userId: "user-1", userRole: "LAWYER" }, res, next);

    expect(next).toHaveBeenCalledWith(error);
    expect(res.status).not.toHaveBeenCalled();
  });
});
