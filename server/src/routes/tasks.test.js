import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "test-only-fake-secret";

vi.mock("../prisma.js", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    case: { findFirst: vi.fn() },
    task: { create: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../app.js";
import { prisma } from "../prisma.js";

const TEST_SECRET = "test-only-fake-secret";
const lawyerToken = jwt.sign({ sub: "lawyer-a", role: "LAWYER" }, TEST_SECRET);
const otherToken = jwt.sign({ sub: "lawyer-b", role: "LAWYER" }, TEST_SECRET);
const clientToken = jwt.sign({ sub: "client-1", role: "CLIENT" }, TEST_SECRET);
const caseId = "11111111-1111-4111-8111-111111111111";
const taskId = "22222222-2222-4222-8222-222222222222";
const baseTask = {
  id: taskId,
  lawyerId: "lawyer-a",
  caseId,
  title: "File reply",
  description: null,
  dueAt: new Date("2026-01-10T09:00:00Z"),
  priority: "HIGH",
  status: "PENDING",
  notes: null,
  completedAt: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  case: null,
};

function expectErrorShape(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(Array.isArray(res.body.error.details)).toBe(true);
}

beforeEach(() => {
  vi.resetAllMocks();
  prisma.user.findUnique.mockImplementation(({ where: { id } }) =>
    Promise.resolve({ id, role: id === "client-1" ? "CLIENT" : "LAWYER" })
  );
  prisma.case.findFirst.mockResolvedValue({ id: caseId });
  prisma.task.create.mockResolvedValue(baseTask);
  prisma.task.findMany.mockResolvedValue([baseTask]);
  prisma.task.findFirst.mockResolvedValue(baseTask);
  prisma.task.update.mockResolvedValue({ ...baseTask, status: "COMPLETED", completedAt: new Date() });
  prisma.task.delete.mockResolvedValue(baseTask);
  prisma.auditLog.create.mockResolvedValue({});
});

describe("tasks CRUD", () => {
  it("creates with token lawyerId and validates case ownership", async () => {
    const res = await request(app)
      .post("/api/tasks")
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ title: "File reply", caseId, priority: "HIGH", lawyerId: "lawyer-evil" });

    expect(res.status).toBe(201);
    const data = prisma.task.create.mock.calls[0][0].data;
    expect(data.lawyerId).toBe("lawyer-a");
    expect(data.caseId).toBe(caseId);
  });

  it("404s when linking another lawyer's case", async () => {
    prisma.case.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .post("/api/tasks")
      .set("Authorization", `Bearer ${lawyerToken}`)
      .send({ title: "X", caseId });
    expectErrorShape(res, 404, "NOT_FOUND");
    expect(prisma.task.create).not.toHaveBeenCalled();
  });

  it("validates title/date/priority/status", async () => {
    for (const body of [{}, { title: "x".repeat(201) }, { title: "Ok", dueAt: "next week" }, { title: "Ok", priority: "WHENEVER" }, { title: "Ok", status: "DOING" }]) {
      const res = await request(app).post("/api/tasks").set("Authorization", `Bearer ${lawyerToken}`).send(body);
      expectErrorShape(res, 400, "VALIDATION_ERROR");
    }
  });

  it("requires lawyer role", async () => {
    expectErrorShape(await request(app).get("/api/tasks"), 401, "UNAUTHENTICATED");
    expectErrorShape(
      await request(app).get("/api/tasks").set("Authorization", `Bearer ${clientToken}`),
      403,
      "FORBIDDEN"
    );
  });

  it("filters/orders in memory scoped to the lawyer", async () => {
    const now = Date.now();
    prisma.task.findMany.mockResolvedValue([
      { ...baseTask, id: "t-low", title: "Low later", priority: "LOW", dueAt: new Date(now + 86400000), status: "PENDING" },
      { ...baseTask, id: "t-urgent", title: "Urgent overdue", priority: "URGENT", dueAt: new Date(now - 86400000), status: "PENDING" },
      { ...baseTask, id: "t-done", title: "Done", priority: "HIGH", dueAt: new Date(now - 86400000), status: "COMPLETED" },
    ]);

    const all = await request(app).get("/api/tasks").set("Authorization", `Bearer ${lawyerToken}`);
    expect(all.body.data.map((t) => t.id)).toEqual(["t-urgent", "t-done", "t-low"]);

    const overdue = await request(app).get("/api/tasks?when=overdue").set("Authorization", `Bearer ${lawyerToken}`);
    expect(overdue.body.data.map((t) => t.id)).toEqual(["t-urgent"]);

    const byPriority = await request(app).get("/api/tasks?sortBy=priority").set("Authorization", `Bearer ${lawyerToken}`);
    expect(byPriority.body.data[0].id).toBe("t-urgent");

    expect(prisma.task.findMany.mock.calls[0][0].where).toEqual({ lawyerId: "lawyer-a" });
  });

  it("completes and reopens with transition guards", async () => {
    const done = await request(app).post(`/api/tasks/${taskId}/complete`).set("Authorization", `Bearer ${lawyerToken}`);
    expect(done.status).toBe(200);
    expect(done.body.task.status).toBe("COMPLETED");

    prisma.task.findFirst.mockResolvedValue({ ...baseTask, status: "COMPLETED" });
    prisma.task.update.mockResolvedValue({ ...baseTask, status: "PENDING", completedAt: null });
    const reopened = await request(app).post(`/api/tasks/${taskId}/reopen`).set("Authorization", `Bearer ${lawyerToken}`);
    expect(reopened.status).toBe(200);
    expect(reopened.body.task.status).toBe("PENDING");

    prisma.task.findFirst.mockResolvedValue({ ...baseTask, status: "CANCELLED" });
    const invalid = await request(app).post(`/api/tasks/${taskId}/complete`).set("Authorization", `Bearer ${lawyerToken}`);
    expectErrorShape(invalid, 409, "INVALID_TRANSITION");
  });

  it("404s other lawyers' tasks on patch/delete", async () => {
    prisma.task.findFirst.mockResolvedValue(null);
    expectErrorShape(
      await request(app).patch(`/api/tasks/${taskId}`).set("Authorization", `Bearer ${otherToken}`).send({ title: "Hijack" }),
      404,
      "NOT_FOUND"
    );
    expectErrorShape(
      await request(app).delete(`/api/tasks/${taskId}`).set("Authorization", `Bearer ${otherToken}`),
      404,
      "NOT_FOUND"
    );
    expect(prisma.task.update).not.toHaveBeenCalled();
    expect(prisma.task.delete).not.toHaveBeenCalled();
  });
});
