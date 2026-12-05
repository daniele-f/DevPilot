import { AcceptanceCriterion, Activity, Note, STATUSES } from './models';

export type TimelineEntry =
  | { id: string; kind: 'note'; created_at: string; note: Note }
  | { id: string; kind: 'activity'; created_at: string; activity: Activity };

function position(entry: TimelineEntry): { time: number; rank: number; key: string } {
  if (entry.kind === 'note') return { time: Date.parse(entry.created_at), rank: 1, key: entry.note.id };
  const event = entry.activity;
  if (event.kind === 'note_deleted' && event.note_created_at) {
    return { time: Date.parse(event.note_created_at), rank: 1, key: event.note_id ?? event.id };
  }
  return { time: Date.parse(entry.created_at), rank: event.kind === 'created' ? 0 : 2, key: event.id };
}

export function storyTimeline(notes: Note[], activity: Activity[]): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    ...notes.map(note => ({ id: `note:${note.id}`, kind: 'note' as const, created_at: note.created_at, note })),
    ...activity.filter(event => event.kind !== 'note_edited' && event.field !== 'next_action').map(event => ({ id: `activity:${event.id}`, kind: 'activity' as const, created_at: event.created_at, activity: event })),
  ];
  return entries.sort((a, b) => {
    const left = position(a), right = position(b);
    return left.time - right.time || left.rank - right.rank ||
      (left.rank === 1 ? left.key.localeCompare(right.key) :
        a.kind === 'activity' && b.kind === 'activity' ? a.activity.sequence - b.activity.sequence : a.id.localeCompare(b.id));
  });
}

export function activityAuthor(event: Activity): string {
  return event.actor === 'user' ? 'Me' : event.actor === 'codex' ? 'Codex' : 'System';
}

export function previewActivityUrl(event: Activity): string | null {
  if (event.kind !== 'preview' || event.field !== 'running' || typeof event.new_value !== 'string') return null;
  const value = event.new_value.replace(/^Card preview ready: /, '');
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

export function activityAction(event: Activity): string {
  if (event.kind === 'preview') {
    return event.field === 'starting' ? 'started a preview'
      : event.field === 'running' ? 'made the preview ready'
      : event.field === 'failed' ? 'reported a preview failure' : 'stopped the preview';
  }
  if (event.kind === 'created') return 'created this story';
  if (event.kind === 'brainstorm_started') return 'started a brainstorm thread';
  if (event.kind === 'note_edited') return 'edited a note';
  if (event.kind === 'note_deleted') return 'removed a note';
  if (event.field === 'archived_at') return `${event.new_value ? 'archived' : 'restored'} this story`;
  if (event.field === 'status') {
    const destination = STATUSES.find(status => status.id === event.new_value)?.label ?? String(event.new_value);
    return `moved this story to ${destination}`;
  }
  if (event.field === 'next_actor') {
    const destination = event.new_value === 'user' ? 'Me' : event.new_value === 'codex' ? 'Codex' : 'Unassigned';
    return `assigned this story to ${destination}`;
  }
  if (event.field === 'type') {
    const value = activityValue(event.new_value, 'type');
    return `changed the type to ${value.charAt(0).toUpperCase()}${value.slice(1)}`;
  }
  if (event.field === 'acceptance_criteria') return checklistAction(checklistChanges(event.old_value, event.new_value));
  const field = (event.field ?? 'story').replaceAll('_', ' ');
  return `changed the ${field}`;
}

function checklistChanges(before: unknown, after: unknown) {
  const isChecklist = (value: unknown): value is AcceptanceCriterion[] => Array.isArray(value) &&
    value.every(entry => entry && typeof entry.text === 'string' && typeof entry.completed === 'boolean');
  // Older activities may represent an empty checklist as null.
  before ??= [];
  after ??= [];
  if (!isChecklist(before) || !isChecklist(after)) return null;

  const unmatched = [...before];
  // Match all unchanged entries first so duplicate labels can be reordered safely.
  const changed = after.filter(entry => {
    const index = unmatched.findIndex(old => old.text === entry.text && old.completed === entry.completed);
    if (index < 0) return true;
    unmatched.splice(index, 1);
    return false;
  });
  const toggled: AcceptanceCriterion[] = [];
  const added = changed.filter(entry => {
    const index = unmatched.findIndex(old => old.text === entry.text);
    if (index < 0) return true;
    unmatched.splice(index, 1);
    toggled.push(entry);
    return false;
  });
  const relabeled = added.slice(0, unmatched.length).map((entry, index) => ({
    before: unmatched[index],
    after: entry,
  }));
  return {
    toggled,
    relabeled,
    added: added.slice(relabeled.length),
    removed: unmatched.slice(relabeled.length),
  };
}

export function activityChecklistItems(event: Activity): AcceptanceCriterion[] {
  if (event.field !== 'acceptance_criteria') return [];
  const changes = checklistChanges(event.old_value, event.new_value);
  if (!changes) return [];
  const { toggled, relabeled, added } = changes;
  const checker = event.actor === 'system' ? undefined : event.actor;
  const withChecker = (entry: AcceptanceCriterion): AcceptanceCriterion =>
    entry.completed && !entry.checked_by && checker ? { ...entry, checked_by: checker } : entry;
  return [
    ...toggled.map(withChecker),
    ...relabeled.map(pair => pair.before.completed !== pair.after.completed ? withChecker(pair.after) : pair.after),
    ...added.map(withChecker),
  ];
}

function checklistAction(changes: ReturnType<typeof checklistChanges>): string {
  const fallback = 'changed the acceptance checklist';
  if (!changes) return fallback;
  const { toggled, relabeled, added, removed } = changes;
  const stateChanges = [...toggled, ...relabeled.filter(pair => pair.before.completed !== pair.after.completed)
    .map(pair => pair.after)];
  const checked = stateChanges.filter(entry => entry.completed).length;
  const clauses: string[] = [];
  const append = (verb: string, count: number, noun = 'item') => {
    if (count) clauses.push(`${verb} ${count} acceptance checklist ${noun}${count === 1 ? '' : 's'}`);
  };
  append('added', added.length);
  append('removed', removed.length);
  append('changed', relabeled.length, 'label');
  append('checked', checked);
  append('unchecked', stateChanges.length - checked);
  if (!clauses.length) return fallback;
  return clauses.length === 1 ? clauses[0] : `${clauses.slice(0, -1).join(', ')} and ${clauses.at(-1)}`;
}

export interface ActivityDiffLine {
  kind: 'context' | 'removed' | 'added';
  text: string;
  parts?: { text: string; changed: boolean }[];
}

/** Plain text only: activity values can contain user-authored Markdown or HTML. */
export function activityDetails(event: Activity): { summary: string; lines: ActivityDiffLine[] } {
  const summary = `${activityAuthor(event)} ${activityAction(event)}`;
  if (event.kind === 'created' || event.kind === 'brainstorm_started') return { summary, lines: [] };
  if (event.kind === 'preview') {
    return { summary, lines: activityValue(event.new_value, null).split(/\r?\n/).map(text => ({ kind: 'context', text })) };
  }
  if (event.kind === 'note_deleted') {
    return { summary, lines: activityValue(event.old_value, null).split(/\r?\n/).map(text => ({ kind: 'removed', text })) };
  }
  if (event.field === 'acceptance_criteria') return { summary, lines: [] };
  const isDescription = event.field === 'description';
  const toLines = (value: unknown) => isDescription && (value == null || value === '')
    ? [] : activityValue(value, event.field).split(/\r?\n/);
  const lines = diffTextParts(toLines(event.old_value), toLines(event.new_value));
  if (isDescription) highlightDescriptionChanges(lines);
  return { summary, lines };
}

function highlightDescriptionChanges(lines: ActivityDiffLine[]): void {
  let start = 0;
  for (let end = 0; end <= lines.length; end++) {
    if (end < lines.length && lines[end].kind !== 'context') continue;
    if (start < end) highlightDescriptionBlock(lines.slice(start, end));
    start = end + 1;
  }
}

function highlightDescriptionBlock(lines: ActivityDiffLine[]): void {
  const tokensFor = (kind: 'removed' | 'added') => lines.filter(line => line.kind === kind).flatMap(line =>
    Array.from(line.text.matchAll(/#\d+|[\p{L}\p{N}\p{M}_]+(?:['’\-][\p{L}\p{N}\p{M}_]+)*|\S/gu),
      match => ({ line, start: match.index, text: match[0] })));
  const before = tokensFor('removed'), after = tokensFor('added');
  const changes = diffTextParts(before.map(token => token.text), after.map(token => token.text), 'skip');
  if (!changes.length) return;
  const offsets = new Map<ActivityDiffLine, number>();
  let oldIndex = 0, newIndex = 0;
  for (const change of changes) {
    if (change.kind === 'context') {
      oldIndex++;
      newIndex++;
      continue;
    }
    const { line, start, text } = change.kind === 'removed' ? before[oldIndex++] : after[newIndex++];
    const offset = offsets.get(line) ?? 0;
    const parts = line.parts ??= [];
    const between = line.text.slice(offset, start);
    const previous = parts.at(-1);
    if (previous?.changed && !between.trim()) {
      previous.text += between + text;
    } else {
      if (between) parts.push({ text: between, changed: false });
      parts.push({ text, changed: true });
    }
    offsets.set(line, start + text.length);
  }
  for (const line of lines) {
    const parts = line.parts ??= [];
    const trailing = line.text.slice(offsets.get(line) ?? 0);
    if (trailing) parts.push({ text: trailing, changed: false });
  }
}

function diffTextParts(oldParts: string[], newParts: string[], onLimit: 'show-all' | 'skip' = 'show-all'): ActivityDiffLine[] {
  const lines: ActivityDiffLine[] = [];
  let start = 0;
  while (start < oldParts.length && start < newParts.length && oldParts[start] === newParts[start]) {
    lines.push({ kind: 'context', text: oldParts[start++] });
  }
  let oldEnd = oldParts.length, newEnd = newParts.length;
  while (oldEnd > start && newEnd > start && oldParts[oldEnd - 1] === newParts[newEnd - 1]) {
    oldEnd--; newEnd--;
  }
  const oldCount = oldEnd - start, newCount = newEnd - start;
  // Fall back to line-level changes when a word comparison would be too large.
  const overLimit = oldCount * newCount > 250_000;
  if (overLimit && onLimit === 'skip') return [];
  if (!oldCount || !newCount || overLimit) {
    for (let i = start; i < oldEnd; i++) lines.push({ kind: 'removed', text: oldParts[i] });
    for (let i = start; i < newEnd; i++) lines.push({ kind: 'added', text: newParts[i] });
  } else {
    const lengths = Array.from({ length: oldCount + 1 }, () => new Uint32Array(newCount + 1));
    for (let i = oldCount - 1; i >= 0; i--) {
      for (let j = newCount - 1; j >= 0; j--) {
        lengths[i][j] = oldParts[start + i] === newParts[start + j]
          ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < oldCount || j < newCount) {
      if (i < oldCount && j < newCount && oldParts[start + i] === newParts[start + j]) {
        lines.push({ kind: 'context', text: oldParts[start + i++] }); j++;
      } else if (i < oldCount && (j === newCount || lengths[i + 1][j] >= lengths[i][j + 1])) {
        lines.push({ kind: 'removed', text: oldParts[start + i++] });
      } else {
        lines.push({ kind: 'added', text: newParts[start + j++] });
      }
    }
  }
  for (let i = oldEnd; i < oldParts.length; i++) lines.push({ kind: 'context', text: oldParts[i] });
  return lines;
}

function activityValue(value: unknown, field: string | null): string {
  if (field === 'next_actor') {
    if (value === 'user') return 'Me';
    if (value === 'codex') return 'Codex';
    if (value == null || value === '') return 'Unassigned';
  }
  if (value == null || value === '') return '(empty)';
  if (field === 'status') {
    return STATUSES.find(status => status.id === value)?.label ?? String(value);
  }
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}
