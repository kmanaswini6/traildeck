import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { sendError, validationDetails } from "../errors.js";
import { requireAuth, requireRole } from "../auth.js";
import { caseIdParam } from "../cases.js";
import { aiRateLimiter } from "../rateLimit.js";
import { EmbeddingError } from "../ai/embeddings.js";
import {
  embedQuestion,
  filterByDistance,
  generateGroundedAnswer,
  NOT_FOUND_ANSWER,
  RagError,
  RETRIEVAL_TOP_K,
  retrievalMaxDistance,
  retrieveChunks,
} from "../ai/rag.js";

const router = Router({ mergeParams: true });

const askSchema = z.object({
  question: z.string().trim().min(3).max(2000),
});

async function requireOwnedCase(req, res) {
  const parsed = caseIdParam.safeParse(req.params.caseId);
  if (!parsed.success) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid case id.", validationDetails(parsed.error));
    return null;
  }
  const owned = await prisma.case.findFirst({
    where: { id: parsed.data, lawyerId: req.userId },
    select: { id: true },
  });
  if (!owned) {
    sendError(res, 404, "NOT_FOUND", "Case not found.");
    return null;
  }
  return parsed.data;
}

function toSource(chunk) {
  return {
    chunkId: chunk.chunkId,
    documentId: chunk.documentId,
    documentName: chunk.documentName,
    chunkIndex: chunk.chunkIndex,
    page: chunk.page ?? null,
    snippet: snippetOf(chunk.content),
  };
}

function snippetOf(content) {
  const text = String(content ?? "");
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

async function persistExchange({ caseId, lawyerId, question, answer, sources }) {
  await prisma.$transaction([
    prisma.chatMessage.create({
      data: { caseId, lawyerId, role: "USER", content: question },
    }),
    prisma.chatMessage.create({
      data: { caseId, lawyerId, role: "ASSISTANT", content: answer, sources },
    }),
  ]);
}

// POST /api/cases/:caseId/ask — grounded, case-scoped RAG answer.
// Questions and answers are never logged.
router.post(
  "/ask",
  requireAuth,
  requireRole("LAWYER"),
  aiRateLimiter,
  async (req, res, next) => {
    try {
      const caseId = await requireOwnedCase(req, res);
      if (!caseId) return undefined;

      const parsed = askSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return sendError(res, 400, "VALIDATION_ERROR", "Invalid question.", validationDetails(parsed.error));
      }
      const question = parsed.data.question;

      const indexedCount = await prisma.document.count({
        where: { caseId, indexStatus: "INDEXED" },
      });
      if (indexedCount === 0) {
        return sendError(
          res,
          409,
          "NO_INDEXED_DOCUMENTS",
          "This case has no indexed documents. Process and index a document before asking questions."
        );
      }

      const queryVector = await embedQuestion(question);
      const retrieved = await retrieveChunks({
        lawyerId: req.userId,
        caseId,
        queryVector,
        limit: RETRIEVAL_TOP_K,
      });
      const relevant = filterByDistance(retrieved, retrievalMaxDistance());

      if (relevant.length === 0) {
        await persistExchange({
          caseId,
          lawyerId: req.userId,
          question,
          answer: NOT_FOUND_ANSWER,
          sources: [],
        });
        return res.status(200).json({
          answer: NOT_FOUND_ANSWER,
          citations: [],
          sources: [],
          notFound: true,
        });
      }

      const { answer, citationIds, insufficient } = await generateGroundedAnswer({
        question,
        chunks: relevant,
      });
      const cited = relevant.filter((chunk) => citationIds.includes(chunk.chunkId));
      const sources = cited.map(toSource);

      await persistExchange({
        caseId,
        lawyerId: req.userId,
        question,
        answer,
        sources,
      });

      return res.status(200).json({
        answer,
        citations: sources,
        sources,
        notFound: Boolean(insufficient),
      });
    } catch (err) {
      if (err instanceof RagError || err instanceof EmbeddingError) {
        return sendError(res, err.httpStatus ?? 502, err.code, err.message);
      }
      return next(err);
    }
  }
);

// GET /api/cases/:caseId/ask/history — conversation for this case only.
router.get(
  "/ask/history",
  requireAuth,
  requireRole("LAWYER"),
  async (req, res, next) => {
    try {
      const caseId = await requireOwnedCase(req, res);
      if (!caseId) return undefined;

      const [messages, indexedCount] = await Promise.all([
        prisma.chatMessage.findMany({
          where: { caseId, lawyerId: req.userId },
          orderBy: { createdAt: "asc" },
          select: { id: true, role: true, content: true, sources: true, createdAt: true },
        }),
        prisma.document.count({ where: { caseId, indexStatus: "INDEXED" } }),
      ]);

      return res.status(200).json({
        messages,
        hasIndexedDocuments: indexedCount > 0,
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
