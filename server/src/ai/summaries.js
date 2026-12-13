import { prisma } from "../prisma.js";
import { processDocument } from "../documentProcessor.js";
import {
  buildSummaryPrompt,
  createProvider,
  validateSummary,
} from "./provider.js";

const PROVIDER_TIMEOUT_MS = 30000;

function textFromDocument(document) {
  const raw = document?.extractedText;
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object" && typeof raw.text === "string") return raw.text;
  return "";
}

async function withTimeout(promise, ms) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error("AI provider timed out.");
          error.code = "AI_TIMEOUT";
          reject(error);
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Start (synchronously, for this dev-scale app) AI summary generation for one
// document. Returns a typed result; route layer maps codes to HTTP statuses.
export async function startSummaryProcessing(documentId, lawyerId, caseId) {
  const document = await prisma.document.findFirst({
    where: { id: documentId, caseId },
    select: {
      id: true,
      caseId: true,
      originalName: true,
      extractedText: true,
      status: true,
    },
  });

  if (!document) {
    return { success: false, error: "NOT_FOUND", message: "Document not found." };
  }

  const ownedCase = await prisma.case.findFirst({
    where: { id: document.caseId, lawyerId },
    select: { id: true },
  });
  if (!ownedCase) {
    return { success: false, error: "NOT_FOUND", message: "Document not found." };
  }

  let text = textFromDocument(document);

  // Summaries need extracted text. If extraction has not run, run it once.
  if (!text) {
    const processed = await processDocument(document.id, document.caseId);
    if (!processed.ok) {
      return {
        success: false,
        error: "NOT_PROCESSED",
        message:
          processed.message ||
          "The document has no extracted text. Process the document before summarising.",
      };
    }
    const refreshed = await prisma.document.findFirst({
      where: { id: document.id, caseId: document.caseId },
      select: { extractedText: true },
    });
    text = textFromDocument(refreshed);
  }

  if (!text) {
    return {
      success: false,
      error: "NOT_PROCESSED",
      message: "The document has no extracted text to summarise.",
    };
  }

  const provider = createProvider();
  const prompt = buildSummaryPrompt({
    originalName: document.originalName,
    text,
  });

  let aiResult;
  try {
    aiResult = await withTimeout(
      provider.generateContent([{ role: "user", content: prompt }]),
      PROVIDER_TIMEOUT_MS
    );
  } catch (err) {
    return {
      success: false,
      error: err?.code === "AI_TIMEOUT" ? "AI_TIMEOUT" : "AI_ERROR",
      message:
        err?.code === "AI_TIMEOUT"
          ? "The AI provider did not respond in time. Try again."
          : "The AI provider request failed.",
    };
  }

  if (!aiResult?.success) {
    const code = typeof aiResult?.error === "string" ? aiResult.error : "AI_ERROR";
    return {
      success: false,
      error: code,
      message: aiResult?.message || "The AI provider did not return a usable response.",
    };
  }

  const validated = validateSummary(aiResult.data);
  if (!validated.valid) {
    return {
      success: false,
      error: validated.error,
      message:
        validated.error === "EMPTY_SUMMARY"
          ? "The AI response contained no usable summary fields."
          : "The AI response did not match the expected summary schema.",
    };
  }

  const summary = { ...validated.data, sourceDocument: document.id };

  await prisma.document.update({
    where: { id: document.id },
    data: { aiSummary: summary },
  });

  return {
    success: true,
    data: summary,
    message: "AI summary generated and saved.",
  };
}

export async function getSummary(documentId, lawyerId, caseId) {
  const document = await prisma.document.findFirst({
    where: { id: documentId, caseId },
    select: {
      id: true,
      caseId: true,
      originalName: true,
      aiSummary: true,
      status: true,
      processedAt: true,
    },
  });

  if (!document) {
    return { success: false, error: "NOT_FOUND", message: "Document not found." };
  }

  const ownedCase = await prisma.case.findFirst({
    where: { id: document.caseId, lawyerId },
    select: { id: true },
  });
  if (!ownedCase) {
    return { success: false, error: "NOT_FOUND", message: "Document not found." };
  }

  if (document.aiSummary && typeof document.aiSummary === "object") {
    return {
      success: true,
      data: document.aiSummary,
      status: document.status,
      processedAt: document.processedAt,
    };
  }

  return {
    success: false,
    error: "NOT_PROCESSED",
    message: "No AI summary is available for this document yet.",
  };
}

export default { startSummaryProcessing, getSummary };
