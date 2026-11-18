import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH } from './auth';
import { Item } from './models';
import { NoteDrafts } from './note-drafts';

const item: Item = {
  id: 'draft-card', project_id: 'draft-project', title: 'Drafts', description: '',
  type: 'feature', priority: 'medium', status: 'in_progress', archived_at: null,
  created_at: '', updated_at: '',
};

afterEach(() => {
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('devpilot:note-draft:')) localStorage.removeItem(key);
  }
});

function setup() {
  const user = signal({ id: 'draft-user' });
  TestBed.configureTestingModule({ providers: [{ provide: AUTH, useValue: { user } }] });
  return { user, drafts: TestBed.inject(NoteDrafts) };
}

describe('composer drafts', () => {
  it('preserves existing note storage and restores scoped drafts in a fresh service', () => {
    const { drafts } = setup();
    const noteKey = `devpilot:note-draft:${JSON.stringify(['draft-user', item.project_id, item.id])}`;
    localStorage.setItem(noteKey, 'Existing note');
    expect(drafts.get(item)).toBe('Existing note');
    drafts.set(item, '**Reply**', 'codex:reply');
    const restored = TestBed.runInInjectionContext(() => new NoteDrafts());
    expect(restored.get(item, 'codex:reply')).toBe('**Reply**');
    expect(restored.get(item)).toBe('Existing note');
  });

  it('isolates users, projects, cards, input purposes and individual questions', () => {
    const { user, drafts } = setup();
    drafts.set(item, 'Reply', 'codex:reply');
    for (const purpose of ['note', 'codex:followup', 'codex:answer:run1:request1:q1', 'codex:answer:run2:request1:q1']) {
      expect(drafts.get(item, purpose)).toBe('');
      drafts.set(item, purpose, purpose);
    }
    expect(drafts.get({ ...item, id: 'other-card' }, 'codex:reply')).toBe('');
    expect(drafts.get({ ...item, project_id: 'other-project' }, 'codex:reply')).toBe('');
    user.set({ id: 'other-user' });
    expect(drafts.get(item, 'codex:reply')).toBe('');
    user.set({ id: 'draft-user' });
    expect(drafts.get(item, 'codex:reply')).toBe('Reply');
  });

  it('clears only the captured submitted draft even after changing accounts', () => {
    const { user, drafts } = setup();
    drafts.set(item, 'Sent reply', 'codex:reply');
    const clear = drafts.clearOnSuccess(item, 'Sent reply', 'codex:reply');
    drafts.set(item, 'Keep follow-up', 'codex:followup');
    user.set({ id: 'other-user' });
    drafts.set(item, 'Other account reply', 'codex:reply');
    clear();
    expect(drafts.get(item, 'codex:reply')).toBe('Other account reply');
    user.set({ id: 'draft-user' });
    expect(drafts.get(item, 'codex:reply')).toBe('');
    expect(drafts.get(item, 'codex:followup')).toBe('Keep follow-up');
    expect(TestBed.runInInjectionContext(() => new NoteDrafts()).get(item, 'codex:reply')).toBe('');
  });

  it('keeps newer text and drafts that did not supply the submitted message', () => {
    const { drafts } = setup();
    drafts.set(item, 'Original', 'codex:reply');
    const clear = drafts.clearOnSuccess(item, 'Original', 'codex:reply');
    drafts.set(item, 'Newer text', 'codex:reply');
    clear();
    drafts.clearOnSuccess(item, 'A different message', 'codex:reply')();
    expect(drafts.get(item, 'codex:reply')).toBe('Newer text');
  });

  it('preserves a newer draft written by another tab while sending', () => {
    const { drafts } = setup();
    drafts.set(item, 'Sent reply', 'codex:reply');
    const clear = drafts.clearOnSuccess(item, 'Sent reply', 'codex:reply');
    localStorage.setItem(drafts.context(item, 'codex:reply'), 'New text from another tab');
    clear();
    expect(drafts.get(item, 'codex:reply')).toBe('New text from another tab');
    expect(localStorage.getItem(drafts.context(item, 'codex:reply'))).toBe('New text from another tab');
  });

  it('changes editor context with account identity even when the draft text is identical', () => {
    const { drafts, user } = setup();
    drafts.set(item, 'Same text', 'codex:reply');
    const context = drafts.context(item, 'codex:reply');
    user.set({ id: 'other-user' });
    drafts.set(item, 'Same text', 'codex:reply');
    expect(drafts.context(item, 'codex:reply')).not.toBe(context);
  });

  it('keeps storage warnings until every affected draft is persisted or discarded', () => {
    const { drafts } = setup();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
    drafts.set(item, 'Unsaved answer', 'codex:answer:q1');
    drafts.set(item, 'Saved answer', 'codex:answer:q2');
    expect(drafts.storageFailed()).toBe(true);
    drafts.set(item, '', 'codex:answer:q2');
    expect(drafts.storageFailed()).toBe(true);
    drafts.set(item, '', 'codex:answer:q1');
    expect(drafts.storageFailed()).toBe(false);
  });

  it('retains text in memory and reports unavailable browser storage', () => {
    const { drafts } = setup();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(drafts.get(item, 'codex:reply')).toBe('');
    drafts.set(item, 'Session draft', 'codex:reply');
    expect(drafts.storageFailed()).toBe(true);
    expect(drafts.get(item, 'codex:reply')).toBe('Session draft');
    drafts.clearOnSuccess(item, 'Session draft', 'codex:reply')();
    expect(drafts.get(item, 'codex:reply')).toBe('');
  });
});
