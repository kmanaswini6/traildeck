import { Router } from "express";
import { prisma } from "../prisma.js";
import { requireAuth, requireRole } from "../auth.js";
import { computeMissingDocuments } from "../missingDocuments.js";

const router = Router();
router.use(requireAuth, requireRole("LAWYER"));

const PRIORITY_RANK = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

function summarizeTasks(rows, now) {
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const open = rows.filter((t) => t.status === "PENDING" || t.status === "IN_PROGRESS");
  const isOverdue = (t) => t.dueAt && t.dueAt.getTime() < now.getTime();
  const isToday = (t) =>
    t.dueAt && t.dueAt.getTime() >= todayStart.getTime() && t.dueAt.getTime() < todayStart.getTime() + 86400000;
  const shape = (t) => ({
    id: t.id,
    title: t.title,
    dueAt: t.dueAt,
    priority: t.priority,
    status: t.status,
    caseId: t.caseId,
    caseTitle: t.case?.title ?? null,
    caseNumber: t.case?.caseNumber ?? null,
  });
  const byDueAsc = (a, b) => (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity);
  return {
    dueTodayCount: open.filter(isToday).length,
    overdueCount: open.filter(isOverdue).length,
    upcoming: open.filter((t) => t.dueAt && t.dueAt.getTime() >= now.getTime()).sort(byDueAsc).slice(0, 5).map(shape),
    highPriority: open
      .filter((t) => t.priority === "HIGH" || t.priority === "URGENT")
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || byDueAsc(a, b))
      .slice(0, 5)
      .map(shape),
    recentlyCompleted: rows
      .filter((t) => t.status === "COMPLETED")
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, 5)
      .map(shape),
  };
}

// GET /api/dashboard — single lawyer-scoped aggregate for the dashboard
// page (counts, upcoming hearings, recent cases/documents/AI activity, and
// potentially-missing-document summaries for active cases). Replaces the
// previous client-side fan-out of list/search calls.
router.get("/", async (req, res, next) => {
  try {
    const lawyerId = req.userId;
    const now = new Date();

    const [
      totalCases,
      completedCases,
      clientCount,
      documentCount,
      failedDocumentCount,
      upcomingHearings,
      recentCases,
      recentDocuments,
      recentAiActivity,
      activeCases,
      taskRows,
      calendarHearings,
      calendarRequests,
    ] = await Promise.all([
      prisma.case.count({ where: { lawyerId } }),
      prisma.case.count({ where: { lawyerId, status: "CLOSED" } }),
      prisma.client.count({ where: { lawyerId } }),
      prisma.document.count({ where: { case: { lawyerId } } }),
      prisma.document.count({ where: { case: { lawyerId }, status: "FAILED" } }),
      prisma.hearing.findMany({
        where: { lawyerId, hearingDate: { gte: now } },
        orderBy: { hearingDate: "asc" },
        take: 5,
        select: {
          id: true,
          hearingDate: true,
          purpose: true,
          court: true,
          status: true,
          case: {
            select: { id: true, title: true, caseNumber: true },
          },
        },
      }),
      prisma.case.findMany({
        where: { lawyerId },
        orderBy: { updatedAt: "desc" },
        take: 5,
        select: {
          id: true,
          title: true,
          caseNumber: true,
          status: true,
          type: true,
          updatedAt: true,
          client: { select: { id: true, name: true } },
        },
      }),
      prisma.document.findMany({
        where: { case: { lawyerId } },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          originalName: true,
          status: true,
          createdAt: true,
          caseId: true,
          case: { select: { title: true, caseNumber: true } },
        },
      }),
      prisma.chatMessage.findMany({
        where: { lawyerId, role: "ASSISTANT" },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          content: true,
          createdAt: true,
          caseId: true,
          case: { select: { title: true, caseNumber: true } },
        },
      }),
      prisma.case.findMany({
        where: { lawyerId, status: { in: ["OPEN", "IN_PROGRESS"] } },
        orderBy: { updatedAt: "desc" },
        take: 10,
        select: { id: true, title: true, caseNumber: true, type: true },
      }),
      prisma.task.findMany({
        where: { lawyerId },
        select: {
          id: true,
          title: true,
          dueAt: true,
          priority: true,
          status: true,
          updatedAt: true,
          caseId: true,
          case: { select: { title: true, caseNumber: true } },
        },
      }),
      prisma.hearing.findMany({
        where: { lawyerId, status: { not: "CANCELLED" } },
        orderBy: { hearingDate: "asc" },
        select: {
          id: true,
          hearingDate: true,
          purpose: true,
          court: true,
          status: true,
          case: { select: { id: true, title: true, caseNumber: true } },
        },
      }),
      prisma.documentRequest.findMany({
        where: {
          lawyerId,
          dueDate: { not: null },
          status: { in: ["REQUESTED", "UPLOADED", "UNDER_REVIEW"] },
        },
        orderBy: { dueDate: "asc" },
        select: {
          id: true,
          title: true,
          dueDate: true,
          status: true,
          caseId: true,
          case: { select: { title: true, caseNumber: true } },
        },
      }),
    ]);

    const calendarEvents = [
      ...calendarHearings.map((hearing) => ({
        kind: "HEARING",
        id: hearing.id,
        date: hearing.hearingDate,
        title: hearing.purpose || "Hearing",
        status: hearing.status,
        court: hearing.court,
        caseId: hearing.case.id,
        caseTitle: hearing.case.title,
        caseNumber: hearing.case.caseNumber,
      })),
      ...taskRows
        .filter((t) => t.dueAt && (t.status === "PENDING" || t.status === "IN_PROGRESS"))
        .map((t) => ({
          kind: "TASK",
          id: t.id,
          date: t.dueAt,
          title: t.title,
          status: t.status,
          priority: t.priority,
          court: null,
          caseId: t.caseId,
          caseTitle: t.case?.title ?? null,
          caseNumber: t.case?.caseNumber ?? null,
        })),
      ...calendarRequests.map((request) => ({
        kind: "DOCUMENT_REQUEST",
        id: request.id,
        date: request.dueDate,
        title: request.title,
        status: request.status,
        court: null,
        caseId: request.caseId,
        caseTitle: request.case?.title ?? null,
        caseNumber: request.case?.caseNumber ?? null,
      })),
    ].sort((a, b) => new Date(a.date) - new Date(b.date));

    let potentiallyMissing = [];
    if (activeCases.length > 0) {
      const caseIds = activeCases.map((c) => c.id);
      const [caseDocuments, dismissals] = await Promise.all([
        prisma.document.findMany({
          where: { caseId: { in: caseIds } },
          select: { id: true, caseId: true, originalName: true, mimeType: true, structured: true },
        }),
        prisma.missingDocumentDismissal.findMany({
          where: { lawyerId, caseId: { in: caseIds } },
          select: { caseId: true, category: true },
        }),
      ]);

      const docsByCase = new Map(caseIds.map((id) => [id, []]));
      for (const doc of caseDocuments) {
        if (docsByCase.has(doc.caseId)) docsByCase.get(doc.caseId).push(doc);
      }
      const dismissedByCase = new Map(caseIds.map((id) => [id, []]));
      for (const dismissal of dismissals) {
        if (dismissedByCase.has(dismissal.caseId)) {
          dismissedByCase.get(dismissal.caseId).push(dismissal.category);
        }
      }

      potentiallyMissing = activeCases
        .map((caseRecord) => {
          const { missing } = computeMissingDocuments(
            caseRecord,
            docsByCase.get(caseRecord.id) || [],
            dismissedByCase.get(caseRecord.id) || []
          );
          return {
            caseId: caseRecord.id,
            caseTitle: caseRecord.title,
            caseNumber: caseRecord.caseNumber,
            missing: missing.map(({ category, label }) => ({ category, label })),
          };
        })
        .filter((entry) => entry.missing.length > 0);
    }

    return res.status(200).json({
      counts: {
        cases: totalCases,
        activeCases: totalCases - completedCases,
        completedCases,
        clients: clientCount,
        documents: documentCount,
        failedDocuments: failedDocumentCount,
      },
      upcomingHearings: upcomingHearings.map((hearing) => ({
        id: hearing.id,
        hearingDate: hearing.hearingDate,
        purpose: hearing.purpose,
        court: hearing.court,
        status: hearing.status,
        caseId: hearing.case.id,
        caseTitle: hearing.case.title,
        caseNumber: hearing.case.caseNumber,
      })),
      recentCases,
      recentDocuments: recentDocuments.map((doc) => ({
        id: doc.id,
        originalName: doc.originalName,
        status: doc.status,
        createdAt: doc.createdAt,
        caseId: doc.caseId,
        caseTitle: doc.case.title,
        caseNumber: doc.case.caseNumber,
      })),
      recentAiActivity: recentAiActivity.map((message) => ({
        id: message.id,
        snippet: String(message.content ?? "").slice(0, 160),
        createdAt: message.createdAt,
        caseId: message.caseId,
        caseTitle: message.case.title,
        caseNumber: message.case.caseNumber,
      })),
      potentiallyMissing,
      tasks: summarizeTasks(taskRows, now),
      calendarEvents,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
