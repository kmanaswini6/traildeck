import { describe, expect, it, vi } from "vitest";
import {
  EMBEDDING_BATCH_SIZE,
  EmbeddingError,
  GeminiEmbeddingProvider,
  isEmbeddingConfigured,
  normalizeEmbedding,
} from "./embeddings.js";

const vector = (fill = 0.01) => Array.from({ length: 768 }, () => fill);
const normOf = (values) => Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));

function fakeClient(embedContent) {
  return { models: { embedContent } };
}

function providerWith(client, sleep = vi.fn().mockResolvedValue(undefined)) {
  return new GeminiEmbeddingProvider(
    { GEMINI_API_KEY: "test-key-never-printed" },
    { client, sleep, random: () => 0 }
  );
}

describe("normalizeEmbedding", () => {
  it("L2-normalizes a valid 768-dimension vector", () => {
    const normalized = normalizeEmbedding(vector(2));
    expect(normalized).toHaveLength(768);
    expect(normOf(normalized)).toBeCloseTo(1, 6);
    expect(normalized[0]).toBeCloseTo(1 / Math.sqrt(768), 6);
  });

  it("rejects wrong dimensions, non-finite values, and zero vectors", () => {
    expect(() => normalizeEmbedding([1, 2, 3])).toThrow(EmbeddingError);
    const withNaN = vector();
    withNaN[10] = NaN;
    expect(() => normalizeEmbedding(withNaN)).toThrow(EmbeddingError);
    expect(() => normalizeEmbedding(vector(0))).toThrow(EmbeddingError);
    expect(() => normalizeEmbedding(undefined)).toThrow(EmbeddingError);
    try {
      normalizeEmbedding([1]);
    } catch (err) {
      expect(err.code).toBe("EMBEDDING_VALIDATION_ERROR");
    }
  });
});

describe("configuration", () => {
  it("reports configuration from the environment", () => {
    expect(isEmbeddingConfigured({ GEMINI_API_KEY: "k" })).toBe(true);
    expect(isEmbeddingConfigured({ GEMINI_API_KEY: "  " })).toBe(false);
    expect(isEmbeddingConfigured({})).toBe(false);
  });

  it("throws a safe not-configured error when no key and no client exist", async () => {
    const provider = new GeminiEmbeddingProvider({});
    await expect(provider.embedDocuments(["hello"])).rejects.toMatchObject({
      code: "EMBEDDING_NOT_CONFIGURED",
      httpStatus: 503,
    });
  });
});

describe("embedDocuments", () => {
  it("returns normalized vectors and sends the approved request shape", async () => {
    const embedContent = vi.fn().mockResolvedValue({ embeddings: [{ values: vector(3) }] });
    const provider = providerWith(fakeClient(embedContent));

    const [result] = await provider.embedDocuments(["hello world"]);

    expect(normOf(result)).toBeCloseTo(1, 6);
    const params = embedContent.mock.calls[0][0];
    expect(params.model).toBe("gemini-embedding-001");
    expect(params.contents).toEqual(["hello world"]);
    expect(params.config.taskType).toBe("RETRIEVAL_DOCUMENT");
    expect(params.config.outputDimensionality).toBe(768);
    expect(params.config.httpOptions.retryOptions.attempts).toBe(1);
  });

  it("batches at EMBEDDING_BATCH_SIZE and preserves order", async () => {
    const total = EMBEDDING_BATCH_SIZE * 2 + 3;
    const embedContent = vi.fn(async ({ contents }) => ({
      embeddings: contents.map((text) => ({ values: vector(text.length) })),
    }));
    const provider = providerWith(fakeClient(embedContent));

    const results = await provider.embedDocuments(
      Array.from({ length: total }, (_, i) => `text-${i}`)
    );

    expect(results).toHaveLength(total);
    expect(embedContent).toHaveBeenCalledTimes(3);
    expect(embedContent.mock.calls.map(([p]) => p.contents.length)).toEqual([
      EMBEDDING_BATCH_SIZE,
      EMBEDDING_BATCH_SIZE,
      3,
    ]);
    for (const result of results) {
      expect(normOf(result)).toBeCloseTo(1, 5);
    }
  });

  it("retries transient 429 failures with exponential backoff, then succeeds", async () => {
    const rateLimited = Object.assign(new Error("slow down SECRET-DETAIL"), { status: 429 });
    const embedContent = vi
      .fn()
      .mockRejectedValueOnce(rateLimited)
      .mockRejectedValueOnce(rateLimited)
      .mockResolvedValue({ embeddings: [{ values: vector() }] });
    const sleep = vi.fn().mockResolvedValue(undefined);
    const provider = providerWith(fakeClient(embedContent), sleep);

    const [result] = await provider.embedDocuments(["hello"]);

    expect(result).toHaveLength(768);
    expect(embedContent).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([250, 500]);
  });

  it("maps exhausted rate limits to a safe error without provider details", async () => {
    const rateLimited = Object.assign(new Error("quota SECRET-DETAIL for key x"), { status: 429 });
    const embedContent = vi.fn().mockRejectedValue(rateLimited);
    const sleep = vi.fn().mockResolvedValue(undefined);
    const provider = providerWith(fakeClient(embedContent), sleep);

    const err = await provider.embedDocuments(["hello"]).catch((e) => e);
    expect(err).toBeInstanceOf(EmbeddingError);
    expect(err.code).toBe("EMBEDDING_RATE_LIMITED");
    expect(err.httpStatus).toBe(503);
    expect(err.message).not.toContain("SECRET-DETAIL");
    expect(embedContent).toHaveBeenCalledTimes(3);
  });

  it("does not retry non-retryable provider errors", async () => {
    const badRequest = Object.assign(new Error("bad input SECRET"), { status: 400 });
    const embedContent = vi.fn().mockRejectedValue(badRequest);
    const sleep = vi.fn().mockResolvedValue(undefined);
    const provider = providerWith(fakeClient(embedContent), sleep);

    const err = await provider.embedDocuments(["hello"]).catch((e) => e);
    expect(err.code).toBe("EMBEDDING_PROVIDER_ERROR");
    expect(err.message).not.toContain("SECRET");
    expect(embedContent).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("maps timeouts after bounded retries", async () => {
    const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const embedContent = vi.fn().mockRejectedValue(timeout);
    const provider = providerWith(fakeClient(embedContent));

    const err = await provider.embedDocuments(["hello"]).catch((e) => e);
    expect(err.code).toBe("EMBEDDING_TIMEOUT");
    expect(err.httpStatus).toBe(504);
    expect(embedContent).toHaveBeenCalledTimes(3);
  });

  it("rejects malformed provider responses without retrying", async () => {
    const embedContent = vi
      .fn()
      .mockResolvedValue({ embeddings: [{ values: [1, 2, 3] }] });
    const provider = providerWith(fakeClient(embedContent));

    const err = await provider.embedDocuments(["hello"]).catch((e) => e);
    expect(err.code).toBe("EMBEDDING_VALIDATION_ERROR");
    expect(embedContent).toHaveBeenCalledTimes(1);
  });

  it("returns [] for no texts without calling the provider", async () => {
    const embedContent = vi.fn();
    const provider = providerWith(fakeClient(embedContent));
    await expect(provider.embedDocuments([])).resolves.toEqual([]);
    expect(embedContent).not.toHaveBeenCalled();
  });
});
