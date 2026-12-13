import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../app.js";
import {
  disconnectRealDb,
  getLawyerFixtures,
  prisma,
  RUN_ID,
  signAs,
} from "../test-support/realDb.js";

// NOT RUN without explicit approval and two approved lawyer fixtures. Creates
// and eventually deletes one uniquely named client through the real API.
let lawyerA;
let lawyerB;
let tokenA;
let tokenB;
let created;
const clientName = `Integration Client ${RUN_ID}`;
const clientEmail = `integration-client-${RUN_ID}@traildeck.local`;

beforeAll(async () => {
  ({ lawyerA, lawyerB } = await getLawyerFixtures());
  tokenA = signAs(lawyerA);
  tokenB = signAs(lawyerB);
  const response = await request(app)
    .post("/api/clients")
    .set("Authorization", `Bearer ${tokenA}`)
    .send({ name: clientName, email: clientEmail, phone: "+1-555-0100" });
  expect(response.status).toBe(201);
  created = response.body.client;
});

afterAll(async () => {
  try {
    if (created?.id) {
      await prisma.client.deleteMany({ where: { id: created.id } });
    }
  } finally {
    await disconnectRealDb();
  }
});

describe("real database client isolation and CRUD", () => {
  it("persists the owner from the verified token, not the request", async () => {
    expect(created.name).toBe(clientName);
    expect(created.email).toBe(clientEmail);
    expect(created).not.toHaveProperty("lawyerId");
    const stored = await prisma.client.findUnique({
      where: { id: created.id },
      select: { lawyerId: true },
    });
    expect(stored.lawyerId).toBe(lawyerA.id);
  });

  it("returns matching records only to their owner in search", async () => {
    const mine = await request(app)
      .get(`/api/clients?q=${encodeURIComponent(RUN_ID)}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(mine.status).toBe(200);
    expect(mine.body.data.some((client) => client.id === created.id)).toBe(true);

    const other = await request(app)
      .get(`/api/clients?q=${encodeURIComponent(RUN_ID)}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(other.status).toBe(200);
    expect(other.body.total).toBe(0);
    expect(other.body.data).toEqual([]);
  });

  it("returns 404 to another lawyer for profile, edit, and delete", async () => {
    const profile = await request(app)
      .get(`/api/clients/${created.id}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(profile.status).toBe(404);

    const edit = await request(app)
      .patch(`/api/clients/${created.id}`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ name: "Cross-lawyer edit" });
    expect(edit.status).toBe(404);

    const deletion = await request(app)
      .delete(`/api/clients/${created.id}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(deletion.status).toBe(404);
  });

  it("edits owned fields and clears optional values with null", async () => {
    const response = await request(app)
      .patch(`/api/clients/${created.id}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ name: `${clientName} Updated`, email: null, phone: null });
    expect(response.status).toBe(200);
    expect(response.body.client.name).toBe(`${clientName} Updated`);
    expect(response.body.client.email).toBeNull();
    expect(response.body.client.phone).toBeNull();
  });

  it("deletes the owned client and then returns 404", async () => {
    const deletion = await request(app)
      .delete(`/api/clients/${created.id}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(deletion.status).toBe(204);
    expect(deletion.text).toBe("");

    const profile = await request(app)
      .get(`/api/clients/${created.id}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(profile.status).toBe(404);
  });
});
