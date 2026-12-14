import { describe, expect, it } from "vitest";
import { chunkText } from "./chunking.js";

const sentence = (n) => `Sentence number ${n} about the contract filing deadline.`;

describe("chunkText", () => {
  it("returns a single exact chunk for short documents", () => {
    const text = "The court filing deadline is thirty days after signing.";
    expect(chunkText(text)).toEqual([{ text, page: null }]);
  });

  it("returns no chunks for empty, whitespace-only, or non-string input", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText("   \n\t  ")).toEqual([]);
    expect(chunkText(null)).toEqual([]);
    expect(chunkText(undefined)).toEqual([]);
  });

  it("validates chunking options", () => {
    expect(() => chunkText("x", { targetSize: 0 })).toThrow(RangeError);
    expect(() => chunkText("x", { targetSize: 100, overlap: 100 })).toThrow(RangeError);
    expect(() => chunkText("x", { targetSize: 100, overlap: -1 })).toThrow(RangeError);
  });

  it("is deterministic", () => {
    const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join(" ");
    expect(chunkText(text)).toEqual(chunkText(text));
  });

  it("chunks long documents within the target size with overlap and full coverage", () => {
    const sentences = Array.from({ length: 80 }, (_, i) => sentence(i));
    const text = sentences.join(" ");
    const chunks = chunkText(text);

    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeGreaterThan(0);
      expect(chunk.text.length).toBeLessThanOrEqual(1000);
      expect(chunk.page).toBeNull();
      // Every chunk is an exact substring of the source.
      expect(text).toContain(chunk.text);
    }
    // Full coverage: every source sentence appears in at least one chunk.
    for (const s of sentences) {
      expect(chunks.some((chunk) => chunk.text.includes(s))).toBe(true);
    }
    // Overlap: consecutive chunks share text (end of one inside the next).
    for (let i = 1; i < chunks.length; i += 1) {
      const previous = chunks[i - 1].text;
      const shared = chunks[i].text
        .split(" ")
        .slice(0, 3)
        .join(" ");
      expect(previous).toContain(shared);
    }
  });

  it("respects sentence boundaries for ordinary text", () => {
    const text = Array.from({ length: 40 }, (_, i) => sentence(i)).join(" ");
    for (const chunk of chunkText(text)) {
      expect(chunk.text.endsWith(".")).toBe(true);
    }
  });

  it("hard-splits a single oversized sentence/run without losing text", () => {
    const words = Array.from({ length: 600 }, (_, i) => `word${i}`);
    const text = words.join(" ");
    const chunks = chunkText(text);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(1000);
      expect(text).toContain(chunk.text);
    }
    expect(chunks[0].text.startsWith("word0")).toBe(true);
    expect(chunks.at(-1).text).toContain("word599");
  });

  it("handles paragraph breaks and irregular whitespace", () => {
    const text = `First paragraph sentence one. First paragraph sentence two.\n\n\n  Second paragraph sentence three.   `;
    const chunks = chunkText(text);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toContain("Second paragraph sentence three.");
    expect(chunks[0].text).not.toMatch(/^\s|\s$/);
  });

  it("supports custom target size and zero overlap", () => {
    const text = Array.from({ length: 30 }, (_, i) => sentence(i)).join(" ");
    const chunks = chunkText(text, { targetSize: 200, overlap: 0 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(200);
    }
  });
});
