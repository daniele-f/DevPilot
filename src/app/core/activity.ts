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
  if (event.field === 'acceptance_criteria') return checklistAction(event.old_value, event.new_value);
  const field = event.field === 'acceptance_criteria' ? 'acceptance checklist' : (event.field ?? 'story').replaceAll('_', ' ');
  return `changed the ${field}`;
}

function checklistAction(before: unknown, after: unknown): string {
  const fallback = 'changed the acceptance checklist';
  const isChecklist = (value: unknown): value is AcceptanceCriterion[] => Array.isArray(value) &&
    value.every(entry => entry && typeof entry.text === 'string' && typeof entry.completed === 'boolean');
  // Older activities may represent an empty checklist as null.
  before ??= [];
  after ??= [];
  if (!isChecklist(before) || !isChecklist(after)) return fallback;
  const unmatched = [...before];
  const added: AcceptanceCriterion[] = [];
  let labels = 0, checked = 0, unchecked = 0;
  const compareState = (oldEntry: AcceptanceCriterion, newEntry: AcceptanceCriterion) => {
    if (oldEntry.completed !== newEntry.completed) {
      if (newEntry.completed) checked++;
      else unchecked++;
    }
  };
  for (const entry of after) {
    // Prefer an exact match so reordering duplicate labels does not imply state changes.
    let index = unmatched.findIndex(old => old.text === entry.text && old.completed === entry.completed);
    if (index < 0) index = unmatched.findIndex(old => old.text === entry.text);
    if (index < 0) added.push(entry);
    else compareState(unmatched.splice(index, 1)[0], entry);
  }
  const paired = Math.min(unmatched.length, added.length);
  for (let index = 0; index < paired; index++) {
    labels++;
    compareState(unmatched[index], added[index]);
  }
  const clauses: string[] = [];
  const append = (verb: string, count: number, noun = 'item') => {
    if (count) clauses.push(`${verb} ${count} acceptance checklist ${noun}${count === 1 ? '' : 's'}`);
  };
  append('added', added.length - paired);
  append('removed', unmatched.length - paired);
  append('changed', labels, 'label');
  append('checked', checked);
  append('unchecked', unchecked);
  if (!clauses.length) return fallback;
  return clauses.length === 1 ? clauses[0] : `${clauses.slice(0, -1).join(', ')} and ${clauses.at(-1)}`;
}

export interface ActivityDiffLine {
  kind: 'context' | 'removed' | 'added';
  text: string;
}

/** Plain text only: activity values can contain user-authored Markdown or HTML. */
export function activityDetails(event: Activity): { summary: string; lines: ActivityDiffLine[] } {
  const summary = `${activityAuthor(event)} ${activityAction(event)}`;
  if (event.kind === 'created') return { summary, lines: [] };
  if (event.kind === 'preview') {
    return { summary, lines: activityValue(event.new_value, null).split(/\r?\n/).map(text => ({ kind: 'context', text })) };
  }
  if (event.kind === 'note_deleted') {
    return { summary, lines: activityValue(event.old_value, null).split(/\r?\n/).map(text => ({ kind: 'removed', text })) };
  }
  return { summary, lines: diffLines(activityValue(event.old_value, event.field), activityValue(event.new_value, event.field)) };
}

function diffLines(before: string, after: string): ActivityDiffLine[] {
  const oldLines = before.split(/\r?\n/), newLines = after.split(/\r?\n/);
  const lines: ActivityDiffLine[] = [];
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) {
    lines.push({ kind: 'context', text: oldLines[start++] });
  }
  let oldEnd = oldLines.length, newEnd = newLines.length;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--; newEnd--;
  }
  const oldCount = oldEnd - start, newCount = newEnd - start;
  // Bound the comparison work for very long descriptions; preserve all text in the fallback.
  if (oldCount * newCount > 250_000) {
    lines.push(...oldLines.slice(start, oldEnd).map(text => ({ kind: 'removed' as const, text })),
      ...newLines.slice(start, newEnd).map(text => ({ kind: 'added' as const, text })));
  } else {
    const lengths = Array.from({ length: oldCount + 1 }, () => new Uint32Array(newCount + 1));
    for (let i = oldCount - 1; i >= 0; i--) {
      for (let j = newCount - 1; j >= 0; j--) {
        lengths[i][j] = oldLines[start + i] === newLines[start + j]
          ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < oldCount || j < newCount) {
      if (i < oldCount && j < newCount && oldLines[start + i] === newLines[start + j]) {
        lines.push({ kind: 'context', text: oldLines[start + i++] }); j++;
      } else if (i < oldCount && (j === newCount || lengths[i + 1][j] >= lengths[i][j + 1])) {
        lines.push({ kind: 'removed', text: oldLines[start + i++] });
      } else {
        lines.push({ kind: 'added', text: newLines[start + j++] });
      }
    }
  }
  lines.push(...oldLines.slice(oldEnd).map(text => ({ kind: 'context' as const, text })));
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
  if (field === 'acceptance_criteria' && Array.isArray(value)) {
    if (!value.length) return '(empty checklist)';
    return value.map(entry => {
      if (entry && typeof entry === 'object' && typeof entry.text === 'string') {
        return `${entry.completed ? '[x]' : '[ ]'} ${entry.text}`;
      }
      return JSON.stringify(entry);
    }).join('\n');
  }
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}
