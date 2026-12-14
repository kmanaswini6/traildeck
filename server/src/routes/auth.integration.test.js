import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import bcryptjs from "bcryptjs";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import {
  disconnectRealDb,
  prisma,
  RUN_ID,
} from "../test-support/realDb.js";

// NOT RUN without explicit approval. Creates one unique LAWYER user via
// public registration in the configured development database and deletes it
// afterwards. (Phase 6.1: public registration creates LAWYER accounts only;
// CLIENT portal accounts come from invitation acceptance.)
const email = `integration-${RUN_ID}@traildeck.local`;
const password = `Integration-${RUN_ID}-Pass!`;
let registered;
let loginBody;

beforeAll(async () => {
  const response = await request(app).post("/api/auth/register").send({
    name: "Integration Client",
    email,
    password,
  });
  expect(response.status).toBe(201);
  registered = response.body;
});

afterAll(async () => {
  try {
    await prisma.user.deleteMany({ where: { email } });
  } finally {
    await disconnectRealDb();
  }
});

describe("real database authentication", () => {
  it("stores a LAWYER with a bcrypt hash and never exposes credentials", async () => {
    expect(registered.user.role).toBe("LAWYER");
    expect(registered.user.email).toBe(email);
    expect(JSON.stringify(registered)).not.toContain("passwordHash");
    expect(JSON.stringify(registered)).not.toContain(password);

    const stored = await prisma.user.findUnique({
      where: { email },
      select: { passwordHash: true, role: true },
    });
    expect(stored.role).toBe("LAWYER");
    expect(stored.passwordHash).not.toBe(password);
    expect(await bcryptjs.compare(password, stored.passwordHash)).toBe(true);
  });

  it("logs in and returns the same safe user from /me", async () => {
    const login = await request(app).post("/api/auth/login").send({ email, password });
    expect(login.status).toBe(200);
    expect(login.body.user.id).toBe(registered.user.id);
    loginBody = login.body;

    const payload = jwt.verify(loginBody.token, process.env.JWT_SECRET);
    expect(payload.sub).toBe(registered.user.id);
    expect(payload.role).toBe("LAWYER");

    const me = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${loginBody.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user).toEqual(loginBody.user);
    expect(JSON.stringify(me.body)).not.toContain("passwordHash");
  });

  it("returns 409 for a duplicate email and identical 401s for bad credentials", async () => {
    const duplicate = await request(app).post("/api/auth/register").send({
      name: "Integration Client",
      email,
      password,
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("EMAIL_IN_USE");

    const wrong = await request(app).post("/api/auth/login").send({ email, password: "wrong-password" });
    const unknown = await request(app).post("/api/auth/login").send({
      email: `missing-${RUN_ID}@traildeck.local`,
      password: "wrong-password",
    });
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it("rejects invalid and expired tokens with the established codes", async () => {
    const invalid = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer not.a.token");
    expect(invalid.status).toBe(401);
    expect(invalid.body.error.code).toBe("INVALID_TOKEN");

    const expiredToken = jwt.sign(
      { sub: registered.user.id, role: "CLIENT", exp: Math.floor(Date.now() / 1000) - 60 },
      process.env.JWT_SECRET
    );
    const expired = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${expiredToken}`);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe("TOKEN_EXPIRED");
  });

  it("denies a CLIENT role access to lawyer-only client routes", async () => {
    // A DB-created CLIENT (as invitation acceptance produces) must be
    // refused by lawyer-only routes.
    const clientEmail = `integration-client-${RUN_ID}@traildeck.local`;
    const clientPassword = `Client-${RUN_ID}-Pass!`;
    await prisma.user.create({
      data: {
        name: "Integration Portal Client",
        email: clientEmail,
        passwordHash: await bcryptjs.hash(clientPassword, 10),
        role: "CLIENT",
      },
    });
    try {
      const login = await request(app)
        .post("/api/auth/login")
        .send({ email: clientEmail, password: clientPassword });
      expect(login.status).toBe(200);
      expect(login.body.user.role).toBe("CLIENT");

      const response = await request(app)
        .get("/api/clients")
        .set("Authorization", `Bearer ${login.body.token}`);
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
    } finally {
      await prisma.user.deleteMany({ where: { email: clientEmail } });
    }
  });
});
