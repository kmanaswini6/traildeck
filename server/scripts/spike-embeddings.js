// Phase 4.2 spike: verify Gemini embeddings + pgvector nearest-neighbor
// ranking end to end on six synthetic sentences, using a script-owned
// temporary table that is always dropped afterwards.
//
// Safety gates, in order:
//   1. Unknown CLI arguments are rejected before anything else happens.
//   2. Missing/empty GEMINI_API_KEY exits as "skipped" with no API call and
//      no database access (Prisma is not even imported on this path).
//   3. Without --apply the script is a dry run: it prints the plan and exits
//      without calling Gemini or touching the database.
//   4. Only with --apply AND a configured key does it execute. Passing
//      --apply is the operator's explicit authorization for (a) live Gemini
//      calls and (b) writes limited to the `vector` extension (if missing)
//      and the spike_embeddings_42 table, which is dropped in `finally`.
//
// Usage, from server/:
//   node scripts/spike-embeddings.js            (dry run / skipped advice)
//   node scripts/spike-embeddings.js --apply    (live spike; authorized runs only)
//
// Env: GEMINI_API_KEY (required to execute), GEMINI_EMBEDDING_MODEL
// (optional, default below), DATABASE_URL via server/.env (Prisma).

import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

const EMBEDDING_MODEL = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
const OUTPUT_DIM = 768;
// Hardcoded script-owned table name. Identifiers cannot be bound SQL
// parameters, so this constant is written into DDL/DML text directly; it is
// never derived from argv, env, or user input. All *values* are parameters.
const TABLE = "spike_embeddings_42";

// Five synthetic documents plus one query = six sentences total. Keys are
// stable identifiers used only for assertions and the printed ranking.
const DOCUMENTS = [
  { key: "filing-deadline", text: "The court filing deadline is thirty days after the contract is signed." },
  { key: "filing-submission", text: "Parties must submit signed documents to the court before the deadline expires." },
  { key: "hearing", text: "The hearing about the contract dispute is scheduled for next month." },
  { key: "cooking", text: "Whisk the eggs and flour together, then bake the cake for thirty minutes." },
  { key: "space", text: "Astronomers observed a distant galaxy rotating faster than expected." },
];
const QUERY = {
  key: "query",
  text: "When must signed contract documents be filed with the court?",
};
const EXPECTED_NEAREST = new Set(["filing-deadline", "filing-submission"]);
const UNRELATED_KEYS = ["cooking", "space"];

// Errors we raise ourselves carry only safe, self-authored messages (keys,
// counts, dimensions). Unknown errors (SDK/Prisma) are reported by name and
// HTTP status only, because their messages may embed connection details.
class SpikeError extends Error {}

function printJson(payload) {
  console.log(JSON.stringify(payload, null, 2));
}

function validateAndNormalize(values, label) {
  if (!Array.isArray(values)) {
    throw new SpikeError(`${label}: embedding values are missing or not an array.`);
  }
  if (values.length !== OUTPUT_DIM) {
    throw new SpikeError(`${label}: expected ${OUTPUT_DIM} dimensions, received ${values.length}.`);
  }
  let sumSquares = 0;
  for (const value of values) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new SpikeError(`${label}: embedding contains a non-finite value.`);
    }
    sumSquares += value * value;
  }
  const rawNorm = Math.sqrt(sumSquares);
  if (!Number.isFinite(rawNorm) || rawNorm <= 0) {
    throw new SpikeError(`${label}: embedding norm is not a positive finite number.`);
  }
  const normalized = values.map((value) => value / rawNorm);
  let normalizedSumSquares = 0;
  for (const value of normalized) normalizedSumSquares += value * value;
  const postNorm = Math.sqrt(normalizedSumSquares);
  if (Math.abs(postNorm - 1) > 1e-3) {
    throw new SpikeError(`${label}: normalized norm ${postNorm} deviates from 1.`);
  }
  return { normalized, rawNorm, postNorm };
}

// Builds a pgvector literal from numbers already proven finite. The result
// contains only digits, signs, decimal points and exponents, and is always
// sent to Postgres as a bound parameter with a ::vector cast — never as
// interpolated SQL text.
function toVectorLiteral(values) {
  for (const value of values) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new SpikeError("Refusing to build a vector literal from a non-finite value.");
    }
  }
  return `[${values.map((value) => String(value)).join(",")}]`;
}

async function embedTexts(ai, contents, taskType) {
  const inputs = Array.isArray(contents) ? contents : [contents];
  const startedAt = performance.now();
  let response;
  try {
    response = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents,
      config: { taskType, outputDimensionality: OUTPUT_DIM },
    });
  } catch (err) {
    err.spikeLatencyMs = Math.round(performance.now() - startedAt);
    throw err;
  }
  const latencyMs = Math.round(performance.now() - startedAt);
  const embeddings = response?.embeddings;
  if (!Array.isArray(embeddings) || embeddings.length !== inputs.length) {
    throw new SpikeError(
      `${taskType}: expected ${inputs.length} embeddings, received ${Array.isArray(embeddings) ? embeddings.length : "none"}.`
    );
  }
  const validated = embeddings.map((embedding, index) =>
    validateAndNormalize(embedding?.values, `${taskType}[${index}]`)
  );
  return { validated, latencyMs };
}

async function execute() {
  const startedAt = performance.now();
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });

  // Imported only on the execution path so dry-run/skipped runs never load
  // Prisma, let alone connect.
  const { prisma } = await import("../src/prisma.js");

  let dbPrepAttempted = false;
  let tableDropped = false;
  let result;

  try {
    dbPrepAttempted = true;
    await prisma.$executeRawUnsafe("CREATE EXTENSION IF NOT EXISTS vector");
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS ${TABLE}`);
    await prisma.$executeRawUnsafe(
      `CREATE TABLE ${TABLE} (key TEXT PRIMARY KEY, sentence TEXT NOT NULL, embedding vector(${OUTPUT_DIM}) NOT NULL)`
    );

    const calls = [];
    const allNorms = [];

    const docResult = await embedTexts(
      ai,
      DOCUMENTS.map((doc) => doc.text),
      "RETRIEVAL_DOCUMENT"
    );
    calls.push({ taskType: "RETRIEVAL_DOCUMENT", count: DOCUMENTS.length, latencyMs: docResult.latencyMs });
    allNorms.push(...docResult.validated);

    const queryResult = await embedTexts(ai, QUERY.text, "RETRIEVAL_QUERY");
    calls.push({ taskType: "RETRIEVAL_QUERY", count: 1, latencyMs: queryResult.latencyMs });
    allNorms.push(...queryResult.validated);
    const queryVector = queryResult.validated[0].normalized;

    for (let i = 0; i < DOCUMENTS.length; i += 1) {
      const literal = toVectorLiteral(docResult.validated[i].normalized);
      await prisma.$executeRaw`
        INSERT INTO spike_embeddings_42 (key, sentence, embedding)
        VALUES (${DOCUMENTS[i].key}, ${DOCUMENTS[i].text}, ${literal}::vector)
      `;
    }

    const countRows = await prisma.$queryRaw`
      SELECT count(*)::bigint AS count FROM spike_embeddings_42
    `;
    const storedCount = Number(countRows?.[0]?.count ?? NaN);
    if (storedCount !== DOCUMENTS.length) {
      throw new SpikeError(`Expected ${DOCUMENTS.length} stored vectors, found ${storedCount}.`);
    }

    const queryLiteral = toVectorLiteral(queryVector);
    const rows = await prisma.$queryRaw`
      SELECT key, embedding <=> ${queryLiteral}::vector AS distance
      FROM spike_embeddings_42
      ORDER BY distance ASC
    `;
    if (!Array.isArray(rows) || rows.length !== DOCUMENTS.length) {
      throw new SpikeError(`Ranking returned ${Array.isArray(rows) ? rows.length : "no"} rows.`);
    }
    for (let i = 1; i < rows.length; i += 1) {
      if (Number(rows[i].distance) < Number(rows[i - 1].distance) - 1e-12) {
        throw new SpikeError("Ranking distances are not in ascending order.");
      }
    }
    const rankedKeys = rows.map((row) => row.key);
    if (!EXPECTED_NEAREST.has(rankedKeys[0])) {
      throw new SpikeError(`Unexpected nearest neighbor: ${rankedKeys[0]}.`);
    }
    for (const winnerKey of EXPECTED_NEAREST) {
      const winnerIndex = rankedKeys.indexOf(winnerKey);
      for (const unrelatedKey of UNRELATED_KEYS) {
        if (!(winnerIndex < rankedKeys.indexOf(unrelatedKey))) {
          throw new SpikeError(`${winnerKey} does not outrank ${unrelatedKey}.`);
        }
      }
    }

    result = {
      status: "pass",
      model: EMBEDDING_MODEL,
      requestedDim: OUTPUT_DIM,
      observedDim: OUTPUT_DIM,
      calls,
      norms: {
        rawMin: Math.min(...allNorms.map((n) => n.rawNorm)),
        rawMax: Math.max(...allNorms.map((n) => n.rawNorm)),
        normalizedMin: Math.min(...allNorms.map((n) => n.postNorm)),
        normalizedMax: Math.max(...allNorms.map((n) => n.postNorm)),
      },
      ranking: rows.slice(0, 3).map((row) => ({
        key: row.key,
        distance: Number(Number(row.distance).toFixed(6)),
      })),
      totalMs: Math.round(performance.now() - startedAt),
    };
  } catch (err) {
    process.exitCode = 1;
    result = {
      status: "failed",
      errorName: err?.name ?? "Error",
      httpStatus: typeof err?.status === "number" ? err.status : null,
      latencyMs: typeof err?.spikeLatencyMs === "number" ? err.spikeLatencyMs : null,
      message: err instanceof SpikeError ? err.message : null,
    };
  } finally {
    if (dbPrepAttempted) {
      try {
        await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS ${TABLE}`);
        tableDropped = true;
      } catch {
        process.exitCode = 1;
        result = { status: "failed", stage: "cleanup", errorName: "CleanupError" };
      }
    }
    await prisma.$disconnect();
  }

  // Reported only after cleanup, so tableDropped is always truthful.
  result.tableDropped = tableDropped;
  if (result.status === "failed") {
    console.error(JSON.stringify(result));
  } else {
    printJson(result);
  }
}

// --- Entry gates: argument validation, missing-key skip, dry-run default ---
const KNOWN_ARGS = new Set(["--apply"]);
const unknownArgs = process.argv.slice(2).filter((arg) => !KNOWN_ARGS.has(arg));
const apply = process.argv.includes("--apply");

if (unknownArgs.length > 0) {
  console.error(
    JSON.stringify({
      status: "failed",
      reason: `Unknown argument(s): ${unknownArgs.join(", ")}. Only --apply is supported.`,
      geminiAccess: false,
      databaseAccess: false,
    })
  );
  process.exitCode = 1;
} else if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_API_KEY.trim()) {
  printJson({
    status: "skipped",
    reason: "GEMINI_API_KEY not configured",
    mode: apply ? "apply" : "dry-run",
    model: EMBEDDING_MODEL,
    requestedDim: OUTPUT_DIM,
    plannedDocuments: DOCUMENTS.length,
    plannedCalls: 2,
    geminiAccess: false,
    databaseAccess: false,
  });
} else if (!apply) {
  printJson({
    status: "dry-run",
    reason: "Pass --apply to execute the spike (live Gemini calls + spike table create/drop).",
    mode: "dry-run",
    model: EMBEDDING_MODEL,
    requestedDim: OUTPUT_DIM,
    plannedDocuments: DOCUMENTS.length,
    plannedCalls: 2,
    geminiAccess: false,
    databaseAccess: false,
  });
} else {
  await execute();
}
