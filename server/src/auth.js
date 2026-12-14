import { createHash, randomBytes } from "node:crypto";
import bcryptjs from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { sendError } from "./errors.js";
import { prisma } from "./prisma.js";

// Role authorization. Runs after requireAuth and uses its token claims, then
// confirms the user still exists and still has the required role. This prevents
// deleted or demoted users from retaining access until their JWT expires.
export function requireRole(...roles) {
  return async (req, res, next) => {
    if (!req.userId) {
      return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    }
    if (!roles.includes(req.userRole)) {
      return sendError(res, 403, "FORBIDDEN", "Access denied.");
    }
    try {
      const currentUser = await prisma.user.findUnique({
        where: { id: req.userId },
        select: { id: true, role: true },
      });
      if (!currentUser) {
        return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
      }
      if (!roles.includes(currentUser.role)) {
        return sendError(res, 403, "FORBIDDEN", "Access denied.");
      }
      req.userRole = currentUser.role;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

// Fields a client is ever allowed to see. Selected explicitly everywhere;
// the password hash is never read into responses.
export const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
};

export function toSafeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

const emailField = z.string().trim().toLowerCase().max(254).email();

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailField,
  // bcrypt only uses the first 72 bytes, so longer passwords are rejected.
  password: z.string().min(8).max(72),
  // NOTE: any `role` key in the body is stripped here and never read.
  // Public registration always creates role LAWYER; CLIENT portal accounts
  // are created only via invitation acceptance (see routes/auth.js).
});

export const loginSchema = z.object({
  email: emailField,
  // Match the registration cap; bcrypt only uses the first 72 bytes.
  password: z.string().min(1).max(72),
});

// Fixed hash for the unknown-email login path: comparing against it keeps
// response timing from revealing whether an email is registered.
const DUMMY_HASH =
  "$2b$10$PHJ1JyKwptVpbqKweBPLL.wiesbakH4xCzI/j9PVlmQe1zTPThl8G";

export async function dummyCompare() {
  await bcryptjs.compare("traildeck-dummy-password-for-timing", DUMMY_HASH);
}

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      "JWT_SECRET is not set. Add it to server/.env (see server/.env.example)."
    );
  }
  return secret;
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, getJwtSecret(), {
    algorithm: "HS256",
    // Short-lived access tokens; refresh tokens (below) carry the session.
    expiresIn: process.env.JWT_EXPIRES_IN || "15m",
  });
}

export const ACCESS_COOKIE = "access_token";
export const REFRESH_COOKIE = "refresh_token";
const REFRESH_DAYS = Number(process.env.REFRESH_TOKEN_DAYS || 7);

export function hashRefreshToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export function getCookie(req, name) {
  const header = req?.headers?.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return rest.join("=");
      }
    }
  }
  return null;
}

function cookieOptions(req, maxAge) {
  const production = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    // Cross-site in production (Vercel ↔ Render) requires None+Secure;
    // same-site in local dev works with Lax.
    sameSite: production ? "none" : "lax",
    secure: production,
    maxAge,
  };
}

// Issues an access token + rotating refresh-token pair: sets HttpOnly
// cookies and returns the access token for the legacy JSON body field
// (kept for backward-compatible clients/tests; cookies are preferred).
export async function issueSession(req, res, user) {
  const accessToken = signToken(user);
  const refreshToken = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + REFRESH_DAYS * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: hashRefreshToken(refreshToken), expiresAt },
  });
  res.cookie(ACCESS_COOKIE, accessToken, cookieOptions(req, 15 * 60 * 1000));
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...cookieOptions(req, REFRESH_DAYS * 24 * 60 * 60 * 1000),
    path: "/api/auth",
  });
  return accessToken;
}

export function clearSessionCookies(req, res) {
  res.clearCookie(ACCESS_COOKIE, cookieOptions(req, 0));
  res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(req, 0), path: "/api/auth" });
}

// Verifies a Bearer JWT or the HttpOnly access cookie, and sets
// req.userId / req.userRole from the token only. Cookie-authenticated
// state-changing requests must also send `x-csrf-protection: 1` — browsers
// cannot be tricked into adding that custom header cross-origin, which is
// the CSRF defense for cookie transport. Bearer requests are exempt
// (they are not ambient credentials).
export function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  let token = null;
  let viaCookie = false;
  if (header) {
    const [scheme, candidate] = header.split(" ");
    if (scheme !== "Bearer" || !candidate) {
      return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    }
    token = candidate;
  } else {
    token = getCookie(req, ACCESS_COOKIE);
    viaCookie = Boolean(token);
  }
  if (!token) {
    return sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
  }

  let decoded;
  try {
    decoded = jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] });
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      return sendError(res, 401, "TOKEN_EXPIRED", "Token has expired.");
    }
    return sendError(res, 401, "INVALID_TOKEN", "Invalid token.");
  }
  if (
    viaCookie &&
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.headers["x-csrf-protection"] !== "1"
  ) {
    return sendError(res, 403, "CSRF_FAILED", "Cross-site request protection failed.");
  }
  req.userId = decoded.sub;
  req.userRole = decoded.role;
  req.authVia = viaCookie ? "cookie" : "bearer";
  return next();
}
