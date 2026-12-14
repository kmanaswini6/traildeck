// Deterministic text chunking for Phase 4 document indexing.
//
// Splits extracted document text into chunks of approximately
// DEFAULT_TARGET_SIZE characters with DEFAULT_OVERLAP characters of overlap
// between consecutive chunks. Paragraph and sentence boundaries are
// respected wherever practical: units are sentences (a paragraph break also
// ends a unit), units are greedily packed into chunks, and only a single
// oversized unit is hard-split (preferring a whitespace boundary inside the
// window). Chunk text is always an exact substring of the input (only
// leading/trailing whitespace at chunk edges is trimmed), so document text
// is preserved accurately and every part of the input is covered.
//
// Page numbers: the Phase 3 extraction pipeline strips PDF page markers
// before persisting text (see extraction.js), so page provenance is not
// available here and every chunk carries `page: null`.

export const DEFAULT_TARGET_SIZE = 1000;
export const DEFAULT_OVERLAP = 150;

function assertOptions(targetSize, overlap) {
  if (!Number.isInteger(targetSize) || targetSize <= 0) {
    throw new RangeError("chunkText targetSize must be a positive integer.");
  }
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= targetSize) {
    throw new RangeError("chunkText overlap must be an integer in [0, targetSize).");
  }
}

// Split into sentence-like units with exact source offsets. A unit ends at
// sentence punctuation (+ closing quotes/brackets) or at a newline.
// Leading/trailing whitespace is excluded from the offsets.
function splitSentenceUnits(text) {
  const units = [];
  const pattern = /[^.!?\n]+(?:[.!?]+["')\]]*|\n+|$)/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    let start = match.index;
    let end = match.index + match[0].length;
    while (start < end && /\s/.test(text[start])) start += 1;
    while (end > start && /\s/.test(text[end - 1])) end -= 1;
    if (end > start) {
      units.push({ start, end });
    }
  }
  return units;
}

export function chunkText(text, { targetSize = DEFAULT_TARGET_SIZE, overlap = DEFAULT_OVERLAP } = {}) {
  assertOptions(targetSize, overlap);

  if (typeof text !== "string" || !text.trim()) {
    return [];
  }

  const chunks = [];
  const emit = (start, end) => {
    const slice = text.slice(start, end).trim();
    if (slice) {
      chunks.push({ text: slice, page: null });
    }
  };

  // Where the next chunk starts after a chunk ending at `end`: `overlap`
  // characters back, advanced to just after the next whitespace so the
  // overlap begins at a word boundary.
  const overlapStart = (chunkStart, end) => {
    if (overlap === 0) return end;
    let candidate = end - overlap;
    if (candidate <= chunkStart) return end;
    while (candidate < end && !/\s/.test(text[candidate])) candidate += 1;
    while (candidate < end && /\s/.test(text[candidate])) candidate += 1;
    return candidate < end ? candidate : end;
  };

  // Split one oversized unit into pieces of at most targetSize characters,
  // with overlap between consecutive pieces.
  const splitLongUnit = (unit) => {
    let start = unit.start;
    while (start < unit.end) {
      if (unit.end - start <= targetSize) {
        emit(start, unit.end);
        return;
      }
      let end = start + targetSize;
      const window = text.slice(start, end);
      const lastWhitespace = Math.max(
        window.lastIndexOf(" "),
        window.lastIndexOf("\n"),
        window.lastIndexOf("\t")
      );
      if (lastWhitespace > targetSize * 0.5) {
        end = start + lastWhitespace;
      }
      emit(start, end);
      let next = end - overlap;
      if (next <= start) next = end;
      while (next < end && !/\s/.test(text[next])) next += 1;
      while (next < end && /\s/.test(text[next])) next += 1;
      start = next < end ? next : end;
    }
  };

  const units = splitSentenceUnits(text);
  let current = null;

  for (const unit of units) {
    if (unit.end - unit.start > targetSize) {
      if (current) {
        emit(current.start, current.end);
        current = null;
      }
      splitLongUnit(unit);
      continue;
    }

    if (!current) {
      current = { start: unit.start, end: unit.end };
    } else if (unit.end - current.start <= targetSize) {
      current.end = unit.end;
    } else {
      const previousEnd = current.end;
      emit(current.start, previousEnd);
      let nextStart = overlapStart(current.start, previousEnd);
      if (nextStart >= unit.start || unit.end - nextStart > targetSize) {
        nextStart = unit.start;
      }
      current = { start: nextStart, end: unit.end };
    }
  }

  if (current) {
    emit(current.start, current.end);
  }

  return chunks;
}
