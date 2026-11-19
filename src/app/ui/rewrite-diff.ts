export interface RewriteSegment { text: string; changed: boolean }

// Hirschberg's LCS keeps memory linear even for long descriptions. Whitespace
// is preserved for display but excluded from alignment so it cannot hide edits.
export function rewriteDiff(original: string, suggestion: string): RewriteSegment[] {
  const tokenize = (text: string) => text.match(/\s+|[\p{L}\p{M}\p{N}_]+|[^\s]/gu) ?? [];
  const originalWords = tokenize(original).filter(token => !/^\s+$/u.test(token));
  const tokens = tokenize(suggestion);
  const words = tokens.filter(token => !/^\s+$/u.test(token));
  const unchanged = new Set<number>();

  function lengths(aStart: number, aEnd: number, bStart: number, bEnd: number, reverse: boolean): Uint32Array {
    const row = new Uint32Array(bEnd - bStart + 1);
    for (let i = 0; i < aEnd - aStart; i++) {
      let diagonal = 0;
      const word = originalWords[reverse ? aEnd - 1 - i : aStart + i];
      for (let j = 1; j < row.length; j++) {
        const previous = row[j];
        row[j] = word === words[reverse ? bEnd - j : bStart + j - 1]
          ? diagonal + 1 : Math.max(row[j], row[j - 1]);
        diagonal = previous;
      }
    }
    return row;
  }

  function align(aStart: number, aEnd: number, bStart: number, bEnd: number): void {
    // Most rewrites retain a substantial prefix/suffix. Strip those first.
    while (aStart < aEnd && bStart < bEnd && originalWords[aStart] === words[bStart]) {
      unchanged.add(bStart++); aStart++;
    }
    while (aStart < aEnd && bStart < bEnd && originalWords[aEnd - 1] === words[bEnd - 1]) {
      unchanged.add(--bEnd); aEnd--;
    }
    if (aStart === aEnd || bStart === bEnd) return;
    if (aEnd - aStart === 1) {
      for (let j = bStart; j < bEnd; j++) {
        if (originalWords[aStart] === words[j]) { unchanged.add(j); break; }
      }
      return;
    }
    const middle = Math.floor((aStart + aEnd) / 2);
    const split = (() => {
      const left = lengths(aStart, middle, bStart, bEnd, false);
      const right = lengths(middle, aEnd, bStart, bEnd, true);
      let best = -1, offset = 0;
      for (let j = 0; j <= bEnd - bStart; j++) {
        const score = left[j] + right[bEnd - bStart - j];
        if (score > best) { best = score; offset = j; }
      }
      return bStart + offset;
    })();
    align(aStart, middle, bStart, split);
    align(middle, aEnd, split, bEnd);
  }

  align(0, originalWords.length, 0, words.length);
  let wordIndex = 0;
  return tokens.map(text => ({
    text,
    changed: /^\s+$/u.test(text) ? false : !unchanged.has(wordIndex++),
  }));
}
