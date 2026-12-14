import { GoogleGenAI } from "@google/genai";

// Phase 4 document embeddings: gemini-embedding-001 at 768 dimensions with
// RETRIEVAL_DOCUMENT task type, manual L2 normalization (required for
// truncated dimensions on this model), bounded batches, and a single,
// controlled retry layer.
//
// Retry ownership: the SDK is told attempts=1 per call so backoff lives in
// exactly one place (below) instead of compounding SDK-internal retries.
// Only transient failures (408/429/5xx, timeouts, connection resets) are
// retried, with exponential backoff and jitter. All errors thrown from this
// module are EmbeddingError instances carrying safe, fixed messages —
// provider error text (which can echo request details) is never propagated.

export const EMBEDDING_DIM = 768;
export const EMBEDDING_DEFAULT_MODEL = "gemini-embedding-001";
export const EMBEDDING_BATCH_SIZE = 20;
export const EMBEDDING_MAX_ATTEMPTS = 3;
export const EMBEDDING_TIMEOUT_MS = 30000;

const RETRY_BASE_DELAY_MS = 250;
const RETRY_MAX_DELAY_MS = 5000;

export class EmbeddingError extends Error {
  constructor(code, message, httpStatus) {
    super(message);
    this.name = "EmbeddingError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function notConfiguredError() {
  return new EmbeddingError(
    "EMBEDDING_NOT_CONFIGURED",
    "Embeddings are not configured on the server.",
    503
  );
}

export function isEmbeddingConfigured(env = process.env) {
  return Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim());
}

// Validates one raw embedding and returns its L2-normalized form plus the
// pre/post norms. Throws a safe validation error on any malformed vector.
export function normalizeEmbedding(values) {
  if (!Array.isArray(values)) {
    throw new EmbeddingError(
      "EMBEDDING_VALIDATION_ERROR",
      "The embedding provider returned a malformed embedding.",
      502
    );
  }
  if (values.length !== EMBEDDING_DIM) {
    throw new EmbeddingError(
      "EMBEDDING_VALIDATION_ERROR",
      "The embedding provider returned an embedding with an unexpected dimension.",
      502
    );
  }
  let sumSquares = 0;
  for (const value of values) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new EmbeddingError(
        "EMBEDDING_VALIDATION_ERROR",
        "The embedding provider returned a non-finite embedding value.",
        502
      );
    }
    sumSquares += value * value;
  }
  const rawNorm = Math.sqrt(sumSquares);
  if (!Number.isFinite(rawNorm) || rawNorm <= 0) {
    throw new EmbeddingError(
      "EMBEDDING_VALIDATION_ERROR",
      "The embedding provider returned a zero-length embedding.",
      502
    );
  }
  const normalized = values.map((value) => value / rawNorm);
  let normalizedSumSquares = 0;
  for (const value of normalized) normalizedSumSquares += value * value;
  if (Math.abs(Math.sqrt(normalizedSumSquares) - 1) > 1e-3) {
    throw new EmbeddingError(
      "EMBEDDING_VALIDATION_ERROR",
      "Embedding normalization failed verification.",
      502
    );
  }
  return normalized;
}

function errorStatus(err) {
  return typeof err?.status === "number" ? err.status : null;
}

function isRetryable(err) {
  const status = errorStatus(err);
  if (status === 408 || status === 429 || (status !== null && status >= 500)) {
    return true;
  }
  const name = err?.name ?? "";
  if (name === "TimeoutError" || name === "AbortError") {
    return true;
  }
  const code = err?.code ?? "";
  return ["ECONNRESET", "ETIMEDOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(code);
}

function toEmbeddingError(err) {
  if (err instanceof EmbeddingError) {
    return err;
  }
  const status = errorStatus(err);
  const name = err?.name ?? "";
  if (status === 429 || name === "RateLimitError") {
    return new EmbeddingError(
      "EMBEDDING_RATE_LIMITED",
      "The embedding provider rate limit was reached. Try again shortly.",
      503
    );
  }
  if (status === 408 || name === "TimeoutError" || name === "AbortError") {
    return new EmbeddingError(
      "EMBEDDING_TIMEOUT",
      "The embedding provider did not respond in time.",
      504
    );
  }
  return new EmbeddingError(
    "EMBEDDING_PROVIDER_ERROR",
    "The embedding provider request failed.",
    502
  );
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// pgvector literal for parameterized raw SQL (`$n::vector` casts). Input
// must already be validated finite numbers (normalizeEmbedding output);
// the result contains only digits, signs, decimal points and exponents.
export function toVectorLiteral(values) {
  for (const value of values) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new EmbeddingError(
        "EMBEDDING_VALIDATION_ERROR",
        "Refusing to build a vector literal from a non-finite value.",
        502
      );
    }
  }
  return `[${values.map((value) => String(value)).join(",")}]`;
}

export class GeminiEmbeddingProvider {
  constructor(env = process.env, { client = null, sleep = defaultSleep, random = Math.random } = {}) {
    this.model = env.GEMINI_EMBEDDING_MODEL || EMBEDDING_DEFAULT_MODEL;
    this.sleep = sleep;
    this.random = random;
    this.configured = Boolean(client) || isEmbeddingConfigured(env);
    this.client =
      client ?? (this.configured ? new GoogleGenAI({ apiKey: env.GEMINI_API_KEY.trim() }) : null);
  }

  async embedDocuments(texts) {
    return this.embedTexts(texts, "RETRIEVAL_DOCUMENT");
  }

  async embedQuery(text) {
    const [vector] = await this.embedTexts([text], "RETRIEVAL_QUERY");
    return vector;
  }

  async embedTexts(texts, taskType) {
    if (!Array.isArray(texts) || texts.some((text) => typeof text !== "string")) {
      throw new EmbeddingError(
        "EMBEDDING_VALIDATION_ERROR",
        "Embedding inputs must be an array of strings.",
        502
      );
    }
    if (texts.length === 0) {
      return [];
    }
    if (!this.configured || !this.client) {
      throw notConfiguredError();
    }

    const results = [];
    for (let offset = 0; offset < texts.length; offset += EMBEDDING_BATCH_SIZE) {
      const batch = texts.slice(offset, offset + EMBEDDING_BATCH_SIZE);
      const vectors = await this.embedBatchWithRetry(batch, taskType);
      results.push(...vectors);
    }
    return results;
  }

  async embedBatchWithRetry(texts, taskType) {
    let lastError = null;
    for (let attempt = 1; attempt <= EMBEDDING_MAX_ATTEMPTS; attempt += 1) {
      try {
        return await this.embedBatchOnce(texts, taskType);
      } catch (err) {
        lastError = err;
        if (err instanceof EmbeddingError || !isRetryable(err) || attempt === EMBEDDING_MAX_ATTEMPTS) {
          throw toEmbeddingError(err);
        }
        const backoff = Math.min(
          RETRY_BASE_DELAY_MS * 2 ** (attempt - 1),
          RETRY_MAX_DELAY_MS
        );
        const jitter = Math.floor(this.random() * 100);
        await this.sleep(backoff + jitter);
      }
    }
    throw toEmbeddingError(lastError);
  }

  async embedBatchOnce(texts, taskType) {
    const response = await this.client.models.embedContent({
      model: this.model,
      contents: texts,
      config: {
        taskType,
        outputDimensionality: EMBEDDING_DIM,
        abortSignal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
        // Single retry layer: this module retries; the SDK must not.
        httpOptions: { retryOptions: { attempts: 1 } },
      },
    });

    const embeddings = response?.embeddings;
    if (!Array.isArray(embeddings) || embeddings.length !== texts.length) {
      throw new EmbeddingError(
        "EMBEDDING_VALIDATION_ERROR",
        "The embedding provider returned an unexpected number of embeddings.",
        502
      );
    }
    return embeddings.map((embedding) => normalizeEmbedding(embedding?.values));
  }
}

export function createEmbeddingProvider(env = process.env, options = {}) {
  return new GeminiEmbeddingProvider(env, options);
}
