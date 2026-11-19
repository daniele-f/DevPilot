export interface ReferencePart { text: string; number?: number; }

/** Recognize references without consuming URLs or Markdown code. */
export function referenceParts(text: string, numbers: ReadonlySet<number>): ReferencePart[] {
  const parts: ReferencePart[] = [];
  const tokens = /(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\1[^\n]*(?:\n|$)|$)|(`+)[\s\S]*?\2|(?:https?:\/\/|mailto:|www\.)[^\s<>]+|#\d+/g;
  let end = 0;
  for (const match of text.matchAll(tokens)) {
    if (match.index! > end) parts.push({ text: text.slice(end, match.index) });
    const number = match[0].startsWith('#') ? Number(match[0].slice(1)) : NaN;
    parts.push({ text: match[0], ...(Number.isSafeInteger(number) && numbers.has(number) ? { number } : {}) });
    end = match.index! + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}

export function referenceHref(number: number): string {
  const url = new URL(location.href);
  url.hash = '';
  url.searchParams.delete('settings-project');
  url.searchParams.set('story', String(number));
  return url.pathname + url.search + url.hash;
}
