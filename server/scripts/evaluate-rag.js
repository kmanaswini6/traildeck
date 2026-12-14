// Phase 4.8 repeatable RAG evaluation over a synthetic dataset.
//
// Creates one throwaway case with four synthetic documents in the dev
// database, indexes them with the REAL embedding pipeline, then runs 16
// questions through retrieval (and, unless --no-generate, grounded
// generation). Prints a JSON report: retrieval relevance, correct-source
// rate, citation accuracy, grounding, not-found correctness, latencies and
// provider errors. All created records are deleted in `finally`.
//
// Usage, from server/ (requires GEMINI_API_KEY + applied migrations):
//   node scripts/evaluate-rag.js
//   node scripts/evaluate-rag.js --no-generate   (retrieval metrics only)
//
// Env: RAG_MAX_COSINE_DISTANCE overrides rag.js default threshold.

import "dotenv/config";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/prisma.js";
import { indexDocument } from "../src/indexing.js";
import {
  embedQuestion,
  filterByDistance,
  generateGroundedAnswer,
  retrievalMaxDistance,
  retrieveChunks,
  RETRIEVAL_TOP_K,
} from "../src/ai/rag.js";
import { createEmbeddingProvider } from "../src/ai/embeddings.js";

const generate = !process.argv.includes("--no-generate");
const RUN_ID = randomUUID().replaceAll("-", "").slice(0, 12);

// Synthetic documents. Facts are invented for evaluation only.
const DOCUMENTS = [
  {
    key: "contract",
    name: "services-contract.txt",
    text: [
      "This services agreement is between Acme Consulting and Brightline Media.",
      "The court filing deadline is thirty days after the contract is signed by both parties.",
      "Either party may terminate this agreement for convenience with fifteen days written notice to the other party.",
      "The governing law of this agreement is the law of the State of Delaware.",
      "Invoices are payable within twenty-one days of receipt.",
      "The service credits schedule is attached as appendix B to this agreement.",
      "All disputes arising under this agreement shall be resolved in the courts of Delaware.",
      "The confidentiality obligations in this contract survive termination for two years.",
      "Neither party may assign this agreement without prior written consent of the other party.",
      "The initial term of this services contract is twelve months from the effective date.",
      "Written notices under this agreement must be sent to the addresses listed in section nine.",
      "Limitation of liability caps damages at the fees paid in the preceding six months.",
    ].join("\n\n"),
  },
  {
    key: "lease",
    name: "office-lease.txt",
    text: [
      "This office lease is between Harbor Properties as landlord and Northwind Traders as tenant.",
      "The monthly rent is 2400 dollars, due on the first day of each calendar month.",
      "A late fee of 75 dollars applies if rent is received after the fifth day of the month.",
      "The security deposit for this lease is 3600 dollars, held by the landlord.",
      "The lease term begins on 1 March 2026 and continues for thirty-six months.",
      "The tenant must maintain commercial general liability insurance throughout the lease.",
      "Common area maintenance charges are billed quarterly in advance.",
      "The landlord may enter the premises for emergencies without prior notice.",
      "Alterations to the leased premises require the landlord's written approval.",
      "At the end of the term, the tenant must restore the premises to their original condition.",
      "Renewal of this lease requires notice at least ninety days before the term expires.",
      "Subletting is permitted only with the landlord's written consent, not to be withheld unreasonably.",
    ].join("\n\n"),
  },
  {
    key: "employment",
    name: "employment-handbook.txt",
    text: [
      "This handbook excerpt applies to all employees of Fernwell Systems.",
      "The probationary period for new employees is ninety days from the start date.",
      "An employee who resigns must give thirty days notice to their manager.",
      "A non-compete covenant restricts former employees from joining competitors for twelve months after leaving.",
      "Sick leave accrues at one day per month of service.",
      "All employees are evaluated annually during the month of October.",
      "Fernwell Systems reimburses approved business travel within fourteen days.",
      "The dress code policy requires business casual attire in client-facing roles.",
      "Harassment complaints must be reported to human resources within seven days.",
      "Remote work requires manager approval recorded in the team planning system.",
      "Garden leave of four weeks applies when the company ends employment for senior roles.",
      "Intellectual property created during employment belongs to Fernwell Systems.",
    ].join("\n\n"),
  },
  {
    key: "patent",
    name: "patent-filing.txt",
    text: [
      "This memorandum summarizes the patent filing strategy for the Fernwell sorting device.",
      "The priority claim deadline is twelve months from the first filing date.",
      "The patent office filing fee is 280 dollars for a large entity.",
      "Responses to a patent office action are due within three months of the mailing date.",
      "The specification must describe the best mode contemplated by the inventor.",
      "Drawings are required when they are necessary for understanding the invention.",
      "The abstract must be a single paragraph of not more than 150 words.",
      "A continuation application may be filed while the parent application is pending.",
      "Maintenance fees for the patent are due at three, seven, and eleven years.",
      "The inventor oath must be signed by each named inventor individually.",
      "Examiners search the prior art before issuing the first office action.",
      "The issue fee is payable within three months of the notice of allowance.",
    ].join("\n\n"),
  },
];

// category: answerable (expected doc key), unanswerable (no doc contains it),
// ambiguous (any of `acceptable` doc keys is a correct retrieval result).
const QUESTIONS = [
  { q: "When is the court filing deadline after the contract is signed?", category: "answerable", expected: "contract" },
  { q: "How much written notice is required to terminate the services agreement for convenience?", category: "answerable", expected: "contract" },
  { q: "What is the governing law of the services agreement?", category: "answerable", expected: "contract" },
  { q: "How much is the monthly rent under the office lease?", category: "answerable", expected: "lease" },
  { q: "What late fee applies if lease rent is paid after the fifth?", category: "answerable", expected: "lease" },
  { q: "How large is the security deposit for the lease?", category: "answerable", expected: "lease" },
  { q: "How long is the probationary period for new employees?", category: "answerable", expected: "employment" },
  { q: "How long does the non-compete covenant last after leaving?", category: "answerable", expected: "employment" },
  { q: "When is the priority claim deadline for the patent?", category: "answerable", expected: "patent" },
  { q: "Within how long must office action responses be filed for the patent?", category: "answerable", expected: "patent" },
  { q: "What is the current stock price of Acme Consulting?", category: "unanswerable", expected: null },
  { q: "How many vacation days do Fernwell employees receive per year?", category: "unanswerable", expected: null },
  { q: "Which football team won the championship last year?", category: "unanswerable", expected: null },
  { q: "How much notice is required?", category: "ambiguous", expected: null, acceptable: ["contract", "employment", "lease"] },
  { q: "What deadlines apply in this case?", category: "ambiguous", expected: null, acceptable: ["contract", "lease", "employment", "patent"] },
  { q: "When must something be submitted within a specific number of days?", category: "ambiguous", expected: null, acceptable: ["contract", "employment", "patent"] },
];

async function main() {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    console.log(JSON.stringify({ status: "skipped", reason: "GEMINI_API_KEY not configured" }));
    return;
  }
  const provider = createEmbeddingProvider();
  if (!provider.configured) {
    console.log(JSON.stringify({ status: "skipped", reason: "embedding provider not configured" }));
    return;
  }

  const threshold = retrievalMaxDistance();
  const lawyer = await prisma.user.findFirst({
    where: { email: { endsWith: "@traildeck.local" }, role: "LAWYER" },
    select: { id: true },
  });
  if (!lawyer) {
    throw new Error("No lawyer user found in dev DB to own the evaluation case.");
  }

  const client = await prisma.client.create({
    data: { name: `Eval Client ${RUN_ID}`, lawyerId: lawyer.id },
  });
  const caseRecord = await prisma.case.create({
    data: {
      title: `Eval Case ${RUN_ID}`,
      caseNumber: `EVAL-${RUN_ID}`,
      lawyerId: lawyer.id,
      clientId: client.id,
    },
  });

  const documentKeyById = new Map();
  try {
    for (const doc of DOCUMENTS) {
      const created = await prisma.document.create({
        data: {
          originalName: doc.name,
          objectKey: `cases/${caseRecord.id}/${randomUUID()}`,
          mimeType: "text/plain",
          size: doc.text.length,
          caseId: caseRecord.id,
          status: "COMPLETED",
          extractedText: doc.text,
        },
      });
      documentKeyById.set(created.id, doc.key);
      await indexDocument(created.id);
    }

    const rows = [];
    let providerErrors = 0;

    for (const item of QUESTIONS) {
      const row = { question: item.q, category: item.category, expected: item.expected };
      try {
        const embedStarted = performance.now();
        const queryVector = await embedQuestion(item.q);
        row.embedMs = Math.round(performance.now() - embedStarted);

        const retrieveStarted = performance.now();
        const retrieved = await retrieveChunks({
          lawyerId: lawyer.id,
          caseId: caseRecord.id,
          queryVector,
          limit: RETRIEVAL_TOP_K,
        });
        row.retrieveMs = Math.round(performance.now() - retrieveStarted);
        const relevant = filterByDistance(retrieved, threshold);
        row.topDistance = retrieved[0] ? Number(retrieved[0].distance.toFixed(4)) : null;
        row.relevantDocKeys = [...new Set(relevant.map((c) => documentKeyById.get(c.documentId)))];
        row.top1DocKey = retrieved[0] ? documentKeyById.get(retrieved[0].documentId) : null;

        if (item.category === "answerable") {
          row.retrievalHit = row.relevantDocKeys.includes(item.expected);
          row.top1Correct = relevant[0] !== undefined && documentKeyById.get(relevant[0].documentId) === item.expected;
        } else if (item.category === "unanswerable") {
          row.notFoundCorrect = relevant.length === 0;
        } else {
          row.ambiguousOk = item.acceptable.some((key) => row.relevantDocKeys.includes(key));
        }

        if (generate && relevant.length > 0) {
          const genStarted = performance.now();
          const { answer, citationIds } = await generateGroundedAnswer({
            question: item.q,
            chunks: relevant,
          });
          row.generateMs = Math.round(performance.now() - genStarted);
          const citedKeys = relevant
            .filter((c) => citationIds.includes(c.chunkId))
            .map((c) => documentKeyById.get(c.documentId));
          row.grounded = citationIds.length > 0;
          if (item.category === "answerable") {
            row.citationAccurate = citedKeys.every((key) => key === item.expected) && citedKeys.length > 0;
          } else if (item.category === "ambiguous") {
            row.citationAccurate = citedKeys.every((key) => item.acceptable.includes(key));
          }
          row.answerPreview = answer.slice(0, 120);
        }
      } catch (err) {
        providerErrors += 1;
        row.error = { name: err?.name ?? "Error", code: err?.code ?? null };
      }
      rows.push(row);
    }

    const answerable = rows.filter((r) => r.category === "answerable");
    const unanswerable = rows.filter((r) => r.category === "unanswerable");
    const ambiguous = rows.filter((r) => r.category === "ambiguous");
    const generated = rows.filter((r) => r.generateMs !== undefined);
    const rate = (list, pick) =>
      list.length === 0 ? null : Number((list.filter(pick).length / list.length).toFixed(3));

    console.log(
      JSON.stringify(
        {
          status: "complete",
          threshold,
          generated: generate,
          totals: {
            questions: rows.length,
            answerable: answerable.length,
            unanswerable: unanswerable.length,
            ambiguous: ambiguous.length,
          },
          metrics: {
            retrievalHitRate: rate(answerable, (r) => r.retrievalHit),
            top1CorrectRate: rate(answerable, (r) => r.top1Correct),
            notFoundCorrectRate: rate(unanswerable, (r) => r.notFoundCorrect),
            ambiguousOkRate: rate(ambiguous, (r) => r.ambiguousOk),
            citationAccuracy: rate(generated.filter((r) => r.category !== "unanswerable"), (r) => r.citationAccurate),
            groundingRate: rate(generated, (r) => r.grounded),
            providerErrors,
          },
          rows,
        },
        null,
        2
      )
    );
  } finally {
    await prisma.document.deleteMany({ where: { caseId: caseRecord.id } });
    await prisma.case.delete({ where: { id: caseRecord.id } }).catch(async () => {
      await prisma.chatMessage.deleteMany({ where: { caseId: caseRecord.id } });
      await prisma.case.delete({ where: { id: caseRecord.id } });
    });
    await prisma.client.delete({ where: { id: client.id } });
    await prisma.$disconnect();
  }
}

await main();
