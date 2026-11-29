export interface GitGraphLabel {
  name: string;
  kind?: 'tag';
  base: boolean;
  cardNumber: number | null;
  title: string | null;
}

export interface GitGraphCommit {
  hash: string;
  shortHash: string;
  committedAt: string;
  subject: string;
  author?: string;
  body?: string;
  changedPaths?: string[];
  parents: string[];
  labels: GitGraphLabel[];
}

export interface GitLogFilters { ref?: string; author?: string; since?: string; path?: string }
export interface GitReference { name: string; hash: string; kind: 'branch' | 'tag' }
export interface GitFileChange { status: string; path: string }

interface GitChangeFolder {
  name: string;
  folders: Map<string, GitChangeFolder>;
  files: (GitFileChange & { name: string })[];
  count: number;
}

export function gitChangeTree(files: GitFileChange[], rootName: string): GitChangeFolder {
  const folder = (name: string): GitChangeFolder => ({ name, folders: new Map(), files: [], count: 0 });
  const root = folder(rootName);
  for (const file of files) {
    const parts = file.path.split('/');
    const name = parts.pop()!;
    let parent = root;
    parent.count++;
    for (const part of parts) {
      let child = parent.folders.get(part);
      if (!child) {
        child = folder(part);
        parent.folders.set(part, child);
      }
      parent = child;
      parent.count++;
    }
    parent.files.push({ ...file, name });
  }
  return root;
}

export interface GitGraphPage {
  offset: number;
  snapshot: string;
}

export type GitGraphHistory =
  | { state: 'missing' | 'invalid' | 'empty' }
  | { state: 'ready'; commits: GitGraphCommit[]; references?: GitReference[]; currentBranch?: string | null; hasMore: boolean; nextPage?: GitGraphPage | null };

export function gitCommitClipboardText(commit: GitGraphCommit): string {
  const lines = [`Commit: ${commit.subject}`, `Hash: ${commit.hash}`];
  if (commit.committedAt) lines.unshift(`Date / Time: ${commit.committedAt}`);
  if (commit.author) lines.push('Author: ' + commit.author);
  if (commit.body) lines.push(commit.body);
  if (commit.parents.length) lines.push('Parents: ' + commit.parents.join(', '));
  for (const label of commit.labels) {
    const card = [label.cardNumber === null ? '' : '#' + label.cardNumber, label.title].filter(Boolean).join(' ');
    lines.push(`Branch / Card: ${label.name}${card ? ' · ' + card : ''}`);
  }
  return lines.join('\n');
}

export const minimumGitHistorySearchLength = 3;

export function gitHistorySearchTerm(query: string): string {
  const term = query.trim();
  return Array.from(term).length >= minimumGitHistorySearchLength ? term.toLowerCase() : '';
}

export function gitHistorySearchIndex(commits: GitGraphCommit[], formatTimestamp?: (timestamp: string) => string) {
  return commits.map(commit => {
    const labels = commit.labels.flatMap(label => [
      label.name, label.title, label.cardNumber === null ? null : '#' + label.cardNumber,
    ]);
    const fields: (string | null | undefined)[] = [commit.subject, commit.hash, commit.shortHash, ...labels];
    if (formatTimestamp) fields.push(commit.author, commit.body, commit.committedAt,
      commit.committedAt ? formatTimestamp(commit.committedAt) : '', commit.changedPaths?.join('\n'));
    return { hash: commit.hash, text: fields.join('\n').toLowerCase() };
  });
}

export function matchingGitCommitHashes(index: { hash: string; text: string }[], query: string): string[] {
  const terms = gitHistorySearchWords(query);
  if (!terms.length) return [];
  return index.filter(row => terms.every(word => row.text.includes(word))).map(row => row.hash);
}

export function gitHistorySearchWords(query: string): string[] {
  const term = gitHistorySearchTerm(query);
  return term ? [...new Set(term.split(/\s+/))] : [];
}

export function gitHistoryHighlight(text: string, words: readonly string[]) {
  const folded = text.toLowerCase();
  const ranges: { start: number; end: number }[] = [];
  for (const word of words) {
    if (!word) continue;
    for (let i = folded.indexOf(word); i !== -1; i = folded.indexOf(word, i + 1)) {
      ranges.push({ start: i, end: i + word.length });
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const pieces: { text: string; matched: boolean }[] = [];
  // Some letters expand when lowercased. Map search offsets back to the original spelling.
  const offsets: number[] = [];
  if (folded.length !== text.length) {
    let original = 0;
    for (const letter of text) {
      for (let i = 0; i < letter.toLowerCase().length; i++) offsets.push(original);
      original += letter.length;
    }
  }
  let cursor = 0;
  for (const range of ranges) {
    const start = offsets[range.start] ?? range.start;
    const last = offsets[range.end - 1];
    const end = last === undefined ? range.end : last + (text.codePointAt(last)! > 0xffff ? 2 : 1);
    if (end <= cursor) continue;
    if (start > cursor) pieces.push({ text: text.slice(cursor, start), matched: false });
    if (start <= cursor && pieces.at(-1)?.matched) pieces[pieces.length - 1].text += text.slice(cursor, end);
    else pieces.push({ text: text.slice(Math.max(cursor, start), end), matched: true });
    cursor = end;
  }
  if (cursor < text.length) pieces.push({ text: text.slice(cursor), matched: false });
  return pieces;
}
