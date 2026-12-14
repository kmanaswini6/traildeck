import { createHash } from "node:crypto";
import { Router } from "express";
import bcryptjs from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { acceptInviteRateLimiter, authRateLimiter } from "../rateLimit.js";
import {
  clearSessionCookies,
  getCookie,
  hashRefreshToken,
  issueSession,
  REFRESH_COOKIE,
  SAFE_USER_SELECT,
  dummyCompare,
  loginSchema,
  registerSchema,
  requireAuth,
  toSafeUser,
} from "../auth.js";
import { audit, auditEvent } from "../audit.js";

const router = Router();

function isUniqueViolation(err) {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
  );
}

// Public registration creates LAWYER accounts only (Phase 6.1): client
// portal accounts are created exclusively by accepting a lawyer-issued
// invitation. Any `role` in the request body is stripped and never read.
router.post("/register", authRateLimiter, async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "Invalid request body.",
        validationDetails(parsed.error)
      );
    }
    const { name, email, password } = parsed.data;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return sendError(res, 409, "EMAIL_IN_USE", "Email is already registered.");
    }

    const passwordHash = await bcryptjs.hash(password, 10);
    let user;
    try {
      user = await prisma.user.create({
        data: { name, email, passwordHash, role: "LAWYER" },
        select: SAFE_USER_SELECT,
      });
    } catch (err) {
      // Race: two requests passed the pre-check; the unique index wins.
      if (isUniqueViolation(err)) {
        return sendError(
          res,
          409,
          "EMAIL_IN_USE",
          "Email is already registered."
        );
      }
      throw err;
    }

    req.userId = user.id;
    req.userRole = user.role;
    await audit(req, { action: "AUTH_REGISTERED", resourceType: "User", resourceId: user.id });
    const token = await issueSession(req, res, user);
    await audit(req, { action: "SESSION_CREATED", resourceType: "User", resourceId: user.id });
    return res.status(201).json({ user, token });
  } catch (err) {
    return next(err);
  }
});

const acceptInviteSchema = z.object({
  token: z.string().min(10).max(256),
  // Same password rules as public registration.
  password: z.string().min(8).max(72),
});

class InvalidInviteError extends Error {}

// POST /api/auth/accept-invite — redeem a one-time client invitation.
// Public but strictly rate-limited. Token failures (missing record, used,
// expired, already linked) all return the same generic 400 so the endpoint
// cannot be used to probe token validity. Acceptance is atomic: the invite
// is claimed with a conditional update inside the transaction that creates
// the CLIENT user and links Client.userId, so concurrent replays lose.
router.post("/accept-invite", acceptInviteRateLimiter, async (req, res, next) => {
  try {
    const parsed = acceptInviteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "Invalid request body.",
        validationDetails(parsed.error)
      );
    }
    const { token, password } = parsed.data;
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const passwordHash = await bcryptjs.hash(password, 10);
    const now = new Date();

    let user;
    try {
      user = await prisma.$transaction(async (tx) => {
        const invite = await tx.clientInvite.findUnique({
          where: { tokenHash },
          include: {
            client: { select: { id: true, name: true, email: true, userId: true } },
          },
        });
        if (
          !invite ||
          invite.usedAt ||
          invite.expiresAt <= now ||
          invite.client.userId ||
          !invite.client.email
        ) {
          throw new InvalidInviteError("invalid invite");
        }

        const claim = await tx.clientInvite.updateMany({
          where: { id: invite.id, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (claim.count !== 1) {
          throw new InvalidInviteError("invalid invite");
        }

        let created;
        try {
          created = await tx.user.create({
            data: {
              name: invite.client.name,
              email: invite.client.email,
              passwordHash,
              role: "CLIENT",
            },
            select: SAFE_USER_SELECT,
          });
        } catch (err) {
          if (isUniqueViolation(err)) {
            const conflict = new Error("email in use");
            conflict.code = "EMAIL_IN_USE";
            throw conflict;
          }
          throw err;
        }

        await tx.client.update({
          where: { id: invite.client.id },
          data: { userId: created.id },
        });
        return created;
      });
    } catch (err) {
      if (err instanceof InvalidInviteError) {
        return sendError(res, 400, "INVALID_INVITE", "This invitation link is invalid or has expired.");
      }
      if (err?.code === "EMAIL_IN_USE") {
        return sendError(res, 409, "EMAIL_IN_USE", "Email is already registered.");
      }
      if (err?.code === "P2034") {
        // Concurrent acceptance conflicted at commit: the other request
        // won the token. Same generic answer as any invalid token.
        return sendError(res, 400, "INVALID_INVITE", "This invitation link is invalid or has expired.");
      }
      throw err;
    }

    req.userId = user.id;
    req.userRole = user.role;
    await audit(req, { action: "INVITE_ACCEPTED", resourceType: "User", resourceId: user.id });
    const accessToken = await issueSession(req, res, user);
    await audit(req, { action: "SESSION_CREATED", resourceType: "User", resourceId: user.id });
    return res.status(201).json({ user, token: accessToken });
  } catch (err) {
    return next(err);
  }
});

router.post("/login", authRateLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "Invalid request body.",
        validationDetails(parsed.error)
      );
    }
    const { email, password } = parsed.data;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Same work as a real check: timing must not reveal unknown emails.
      await dummyCompare();
      await auditEvent({
        ip: req.ip,
        action: "LOGIN_FAILURE",
        resourceType: "User",
        metadata: { emailHash: createHash("sha256").update(email).digest("hex").slice(0, 16) },
      });
      return sendError(
        res,
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password."
      );
    }

    const ok = await bcryptjs.compare(password, user.passwordHash);
    if (!ok) {
      await auditEvent({
        actorId: user.id,
        actorRole: user.role,
        ip: req.ip,
        action: "LOGIN_FAILURE",
        resourceType: "User",
        resourceId: user.id,
      });
      return sendError(
        res,
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password."
      );
    }

    const safeUser = toSafeUser(user);
    req.userId = user.id;
    req.userRole = user.role;
    await audit(req, { action: "LOGIN_SUCCESS", resourceType: "User", resourceId: user.id });
    const token = await issueSession(req, res, user);
    await audit(req, { action: "SESSION_CREATED", resourceType: "User", resourceId: user.id });
    return res.status(200).json({ user: safeUser, token });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/refresh — rotate the refresh token and mint a new access
// token. Replaying an already-rotated token revokes the user's whole
// token family (possible theft) and returns generic 401.
router.post("/refresh", authRateLimiter, async (req, res, next) => {
  try {
    const raw =
      getCookie(req, REFRESH_COOKIE) ||
      (typeof req.body?.refreshToken === "string" ? req.body.refreshToken : null);
    if (!raw) {
      return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    }
    const tokenHash = hashRefreshToken(raw);
    const existing = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { select: SAFE_USER_SELECT } },
    });
    if (!existing) {
      return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    }
    const now = new Date();
    if (existing.revokedAt || existing.expiresAt <= now) {
      if (existing.revokedAt) {
        // Replay of a rotated/revoked token: revoke the whole family.
        await prisma.refreshToken.updateMany({
          where: { userId: existing.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await auditEvent({
          actorId: existing.userId,
          actorRole: existing.user?.role ?? null,
          ip: req.ip,
          action: "SESSION_REPLAY_DETECTED",
          resourceType: "User",
          resourceId: existing.userId,
        });
      }
      return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    }
    if (!existing.user) {
      return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    }

    const user = existing.user;
    // Atomic claim first: exactly one concurrent rotation wins.
    const claim = await prisma.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (claim.count !== 1) {
      await prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await auditEvent({
        actorId: user.id,
        actorRole: user.role,
        ip: req.ip,
        action: "SESSION_REPLAY_DETECTED",
        resourceType: "User",
        resourceId: user.id,
      });
      return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    }
    req.userId = user.id;
    req.userRole = user.role;
    const token = await issueSession(req, res, user);
    const rows = await prisma.refreshToken.findMany({
      where: { userId: user.id, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true },
      take: 1,
    });
    if (rows[0]) {
      await prisma.refreshToken.update({
        where: { id: existing.id },
        data: { replacedById: rows[0].id },
      });
    }
    await audit(req, { action: "SESSION_REFRESHED", resourceType: "User", resourceId: user.id });
    return res.status(200).json({ user, token });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/logout — revoke the presented refresh token (if any) and
// clear cookies. Always 204 so clients can rely on it.
router.post("/logout", async (req, res, next) => {
  try {
    const raw =
      getCookie(req, REFRESH_COOKIE) ||
      (typeof req.body?.refreshToken === "string" ? req.body.refreshToken : null);
    if (raw) {
      const tokenHash = hashRefreshToken(raw);
      const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
      if (existing && !existing.revokedAt) {
        await prisma.refreshToken.update({
          where: { id: existing.id },
          data: { revokedAt: new Date() },
        });
        await auditEvent({
          actorId: existing.userId,
          ip: req.ip,
          action: "SESSION_REVOKED",
          resourceType: "User",
          resourceId: existing.userId,
        });
      }
    }
    clearSessionCookies(req, res);
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: SAFE_USER_SELECT,
    });
    if (!user) {
      return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    }
    return res.status(200).json({ user });
  } catch (err) {
    return next(err);
  }
});

export default router;
