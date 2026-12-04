const fullFileKey = 'devpilot:history-diff:full-file';
const layoutKey = 'devpilot:history-diff:layout';
const wrapKey = 'devpilot:history-diff:wrap';

export function readDiffWrapPreference(): boolean | null {
  try {
    const saved = localStorage.getItem(wrapKey);
    return saved === 'true' ? true : saved === 'false' ? false : null;
  } catch { return null; }
}

export function saveDiffWrapPreference(wrap: boolean): void {
  try { localStorage.setItem(wrapKey, String(wrap)); }
  catch { /* The active view remains usable without storage. */ }
}

export function readSideBySidePreference(): boolean {
  try { return localStorage.getItem(layoutKey) === 'split'; }
  catch { return false; }
}

export function saveSideBySidePreference(split: boolean): void {
  try { localStorage.setItem(layoutKey, split ? 'split' : 'unified'); }
  catch { /* The active layout remains usable without storage. */ }
}

export function readFullFilePreference(): boolean {
  try { return localStorage.getItem(fullFileKey) === 'true'; }
  catch { return false; }
}

export function saveFullFilePreference(full: boolean): void {
  try { localStorage.setItem(fullFileKey, String(full)); }
  catch { /* The active view remains usable without storage. */ }
}

export function diffFoldKey(hash: string, path: string): string {
  return `devpilot:history-diff:folds:${hash}:changes:${path}`;
}

export function readDiffFolds(key: string): Set<number> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return new Set(Array.isArray(saved) ? saved.filter(index => Number.isSafeInteger(index) && index >= 0) : []);
  } catch { return new Set(); }
}

export function saveDiffFolds(key: string, folded: Set<number>): void {
  try {
    if (folded.size) localStorage.setItem(key, JSON.stringify([...folded]));
    else localStorage.removeItem(key);
  } catch { /* The active view remains usable without storage. */ }
}

interface DiffLine {
  changeStart?: number;
  before: number | null;
  after: number | null;
  kind: 'Added' | 'Removed' | '';
  text: string;
}

interface DiffSection {
  title: string;
  range: string;
  lines: DiffLine[];
}

interface SplitRow {
  inline?: { before: TextRun[]; after: TextRun[] };
  gapStart?: 'left' | 'right';
  left?: DiffLine;
  right?: DiffLine;
  changeStart?: number;
}

interface TextRun { text: string; changed: boolean }

export function inlineEditsByLine(rows: SplitRow[]) {
  const edits = new Map<DiffLine, TextRun[]>();
  for (const row of rows) {
    if (row.inline && row.left && row.right) {
      edits.set(row.left, row.inline.before);
      edits.set(row.right, row.inline.after);
    }
  }
  return edits;
}

function inlineChanges(before: string, after: string) {
  const tokens = /[\p{ID_Continue}$]+|\s+|[^\s]/gu;
  const a = before.match(tokens) ?? [], b = after.match(tokens) ?? [];
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const left: TextRun[] = [], right: TextRun[] = [];
  function append(runs: TextRun[], text: string, changed: boolean) {
    if (!text) return;
    const previous = runs.at(-1);
    if (previous?.changed === changed) previous.text += text;
    else runs.push({ text, changed });
  }
  const prefix = a.slice(0, start).join('');
  append(left, prefix, false);
  append(right, prefix, false);
  const width = endB - start + 1;
  const cells = (endA - start + 1) * width;
  // Bound the token comparison for generated or minified lines.
  let i = start, j = start;
  if (i < endA && j < endB && cells <= 65536) {
    const common = new Uint16Array(cells);
    for (let x = endA - 1; x >= start; x--) {
      for (let y = endB - 1; y >= start; y--) {
        const k = (x - start) * width + y - start;
        common[k] = a[x] === b[y] ? 1 + common[k + width + 1] : Math.max(common[k + 1], common[k + width]);
      }
    }
    while (i < endA && j < endB) {
      const k = (i - start) * width + j - start;
      if (a[i] === b[j]) {
        append(left, a[i++], false);
        append(right, b[j++], false);
      } else if (common[k + width] >= common[k + 1]) append(left, a[i++], true);
      else append(right, b[j++], true);
    }
  }
  append(left, a.slice(i, endA).join(''), true);
  append(right, b.slice(j, endB).join(''), true);
  const suffix = a.slice(endA).join('');
  append(left, suffix, false);
  append(right, suffix, false);
  return { before: left, after: right };
}

export function alignDiffLines(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let left: DiffLine[] = [], right: DiffLine[] = [];
  let lastKind: DiffLine['kind'] = '';
  const flush = () => {
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      rows.push({
        inline: left[i]?.kind === 'Removed' && right[i]?.kind === 'Added' && left[i].text !== right[i].text
          ? inlineChanges(left[i].text, right[i].text) : undefined,
        left: left[i], right: right[i], changeStart: left[i]?.changeStart ?? right[i]?.changeStart,
        gapStart: i === left.length ? 'left' : i === right.length ? 'right' : undefined,
      });
    }
    left = [];
    right = [];
  };
  for (const line of lines) {
    // Git's missing-newline marker belongs to the preceding side.
    const kind: DiffLine['kind'] = line.before === null && line.after === null ? lastKind : line.kind;
    if (kind === 'Removed') left.push(line);
    else if (kind === 'Added') right.push(line);
    else {
      if (left.length || right.length) flush();
      rows.push({ left: line, right: line });
    }
    lastKind = kind;
  }
  flush();
  return rows;
}

export function parseFileDiff(patch: string) {
  const sections: DiffSection[] = [];
  let section: DiffSection | undefined;
  let before = 0, after = 0;
  let inChange = false, nextChange = 0;
  for (const line of patch.split(/\r?\n/)) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (header) {
      inChange = false;
      before = Number(header[1]);
      after = Number(header[2]);
      section = { title: header[3].trim(), range: line.slice(3, line.indexOf(' @@', 3)), lines: [] };
      sections.push(section);
    } else if (section && line.length) {
      const marker = line[0];
      const hasBefore = marker === '-' || marker === ' ';
      const hasAfter = marker === '+' || marker === ' ';
      const changed = marker === '+' || marker === '-';
      section.lines.push({
        ...(changed && !inChange ? { changeStart: nextChange++ } : {}),
        before: hasBefore ? before++ : null, after: hasAfter ? after++ : null,
        kind: marker === '+' ? 'Added' : marker === '-' ? 'Removed' : '',
        text: hasBefore || hasAfter ? line.slice(1) : line,
      });
      if (changed || marker === ' ') inChange = changed;
    }
  }
  return sections;
}
