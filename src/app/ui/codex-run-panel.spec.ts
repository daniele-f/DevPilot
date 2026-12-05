import { provideZonelessChangeDetection, signal, SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH } from '../core/auth';
import { BrainstormThread, CODEX_RUNS, CodexClient, CodexRequest, CodexRun } from '../core/codex-runs';
import { Item } from '../core/models';
import { REPOSITORY } from '../core/repository';
import { CodexRunPanel } from './codex-run-panel';
import { MARKDOWN_RICH_MODE } from './markdown-mode';

const item: Item = {
  id: 'message-card', project_id: 'message-project', title: 'Messages', description: '',
  type: 'feature', priority: 'medium', status: 'in_progress', archived_at: null,
  created_at: '', updated_at: '',
};
const run: CodexRun = {
  id: 'run1', status: 'review', cwd: 'project', thread_id: 'thread1', summary: '', pending: [],
};

afterEach(() => {
  TestBed.resetTestingModule();
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('devpilot:note-draft:')) localStorage.removeItem(key);
  }
});

function setup() {
  const client: CodexClient = {
    config: vi.fn(async () => ({ cwd: 'project' })),
    configure: vi.fn(async () => ({ cwd: 'project' })),
    state: vi.fn(async () => run),
    start: vi.fn(async () => ({ ...run, status: 'running' as const })),
    reply: vi.fn(async () => ({ ...run, status: 'running' as const })),
    stop: vi.fn(async () => ({ ...run, status: 'interrupted' as const })),
  };
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(),
      { provide: AUTH, useValue: { user: signal({ id: 'message-user' }) } },
      { provide: REPOSITORY, useValue: {} },
      { provide: MARKDOWN_RICH_MODE, useValue: signal(false) },
      { provide: CODEX_RUNS, useValue: client }],
  });
  const fixture = TestBed.createComponent(CodexRunPanel);
  fixture.componentRef.setInput('item', item);
  const panel = fixture.componentInstance;
  panel.run.set(run); panel.loaded.set(true); panel.configured.set(true);
  return { panel, client, fixture };
}

describe('Workspace message focus', () => {
  // jsdom has no layout, but ProseMirror measures the caret when scrolling it into view.
  if (!Range.prototype.getClientRects) {
    Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  }
  if (!Range.prototype.getBoundingClientRect) {
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  }

  it.each(['brainstorm', 'build', 'review'] as const)('focuses the editable composer in %s', async stage => {
    const { panel, fixture } = setup();
    fixture.componentRef.setInput('item', { ...item, status: stage === 'review' ? 'testing' : 'in_progress' });
    fixture.componentRef.setInput('useWorkspace', true);
    fixture.componentRef.setInput('workspaceStage', stage);
    fixture.detectChanges();
    // The initial input change resets the run and loads it asynchronously.
    await vi.waitFor(() => expect(panel.loaded()).toBe(true));
    fixture.detectChanges();
    await fixture.whenStable();

    const composer = fixture.nativeElement.querySelector(
      '#codex-stage-message + .rich-markdown-container [role="textbox"][contenteditable="true"]',
    );
    expect(composer).not.toBeNull();
    expect(panel.focusWorkspaceMessage()).toBe(true);
    // Tiptap sets focus on the next animation frame.
    await vi.waitFor(() => expect(document.activeElement).toBe(composer));

    panel.working.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(panel.focusWorkspaceMessage()).toBe(false);
  });
});

describe('Past brainstorm discussions', () => {
  it('lists each discussion separately and marks the conversation opened from the list', async () => {
    const { panel, client, fixture } = setup();
    const closed: BrainstormThread = {
      id: 'closed', note_id: null, created_at: '2026-12-03T22:49:00Z', closed_at: '2026-12-04T00:00:00Z',
    };
    const open: BrainstormThread = {
      id: 'open', note_id: null, created_at: '2026-12-05T13:26:00Z', closed_at: null,
    };
    client.threads = vi.fn(async () => [closed, open]);
    client.thread = vi.fn(async (_itemId, id) => id === closed.id ? closed : open);
    fixture.componentRef.setInput('useWorkspace', true);
    fixture.componentRef.setInput('workspaceStage', 'brainstorm');
    fixture.detectChanges();
    await vi.waitFor(() => expect(panel.thread()?.id).toBe(open.id));
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    const listSelector = '[dpStoryDisclosure="past-discussions"]';
    const disclosure = host.querySelector<HTMLDetailsElement>(listSelector)!;
    const currentTimestamps = () => Array.from(
      host.querySelectorAll<HTMLTimeElement>(`${listSelector} button[aria-current="true"] time`),
      time => time.dateTime,
    );
    disclosure.open = true;
    const rows = Array.from(disclosure.querySelectorAll('ul > li'));
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.querySelector('time')?.dateTime)).toEqual([closed.created_at, open.created_at]);
    expect(rows.map(row => row.textContent?.trim().split(/\s+/).at(-1))).toEqual(['Closed', 'Open']);
    const previous = rows[0].querySelector('button')!;
    expect(currentTimestamps()).toEqual([open.created_at]);

    host.querySelector<HTMLElement>('.brainstorm-chat')!.scrollIntoView = vi.fn();
    previous.click();
    await vi.waitFor(() => expect(panel.thread()?.id).toBe(closed.id));
    fixture.detectChanges();
    expect(client.thread).toHaveBeenCalledWith(item.id, closed.id);
    expect(host.querySelector('.brainstorm-chat')?.textContent).toContain('Closed · Read only');
    expect(currentTimestamps()).toEqual([closed.created_at]);
  });
});

describe('Brainstorm chat scrolling', () => {
  it('scrolls the chat for new messages but not for unchanged polling responses', async () => {
    const { panel, fixture } = setup();
    fixture.componentRef.setInput('useWorkspace', true);
    fixture.componentRef.setInput('workspaceStage', 'brainstorm');
    fixture.detectChanges();
    await fixture.whenStable();

    const thread: BrainstormThread = { id: 'brainstorm', note_id: null, created_at: '', closed_at: null };
    panel.thread.set(thread);
    fixture.detectChanges();
    const log: HTMLElement = fixture.nativeElement.querySelector('.brainstorm-messages');
    Object.defineProperty(log, 'scrollHeight', { get: () => log.querySelectorAll('article').length * 500 });

    const first = { sequence: 1, author: 'user' as const, body: 'First message', created_at: '' };
    panel.thread.set({ ...thread, messages: [first] });
    fixture.detectChanges();
    expect(log.scrollTop).toBe(500);

    log.scrollTop = 100;
    panel.thread.set({ ...thread, messages: [{ ...first }] });
    fixture.detectChanges();
    expect(log.scrollTop).toBe(100);

    const second = { sequence: 2, author: 'codex' as const, body: 'New reply', created_at: '' };
    panel.thread.set({ ...thread, messages: [first, second] });
    fixture.detectChanges();
    expect(log.scrollTop).toBe(1000);
  });
});

describe('Codex message drafts', () => {
  it('keeps reply and follow-up drafts separate across run status changes', () => {
    const { panel } = setup();
    panel.followup = 'Follow-up';
    panel.run.set({ ...run, status: 'needs_input' });
    expect(panel.followup).toBe('');
    panel.followup = 'Reply';
    panel.run.set(run);
    expect(panel.followup).toBe('Follow-up');
    panel.run.set({ ...run, status: 'needs_input' });
    expect(panel.followup).toBe('Reply');
  });

  it('retains a failed send and clears only the submitted purpose after success', async () => {
    const { panel, client } = setup();
    panel.followup = 'Keep follow-up';
    panel.run.set({ ...run, status: 'needs_input' });
    panel.followup = 'Send reply';
    vi.mocked(client.start).mockRejectedValueOnce(new Error('offline'));
    expect(await panel.start()).toBe(false);
    expect(panel.followup).toBe('Send reply');
    expect(await panel.start()).toBe(true);
    panel.run.set({ ...run, status: 'needs_input' });
    expect(panel.followup).toBe('');
    panel.run.set(run);
    expect(panel.followup).toBe('Keep follow-up');
  });

  it('keeps blocked drafts and does not clear a separate draft for explicit note messages', async () => {
    const { panel, client, fixture } = setup();
    panel.followup = 'Identical text';
    fixture.componentRef.setInput('blocked', true);
    expect(await panel.start()).toBe(false);
    expect(client.start).not.toHaveBeenCalled();
    fixture.componentRef.setInput('blocked', false);
    expect(await panel.start('Identical text')).toBe(true);
    expect(panel.followup).toBe('Identical text');
  });

  it('clears the submitted card draft without clearing a card opened during the send', async () => {
    const { panel, client, fixture } = setup();
    let complete!: (value: CodexRun) => void;
    vi.mocked(client.start).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    panel.followup = 'First card message';
    const sending = panel.start();
    const other = { ...item, id: 'other-message-card' };
    fixture.componentRef.setInput('item', other);
    panel.ngOnChanges({ item: new SimpleChange(item, other, false) });
    panel.followup = 'Other card draft';
    complete({ ...run, status: 'running' });
    await sending;
    expect(panel.followup).toBe('Other card draft');
    expect(panel.drafts.get(item, 'codex:followup')).toBe('');
  });

  it('isolates live answers by request, question and run and clears only successful answers', async () => {
    const { panel, client } = setup();
    const request: CodexRequest = {
      id: 1, kind: 'question', method: 'input', params: { questions: [
        { id: 'q1', header: '', question: 'First?' }, { id: 'q2', header: '', question: 'Second?' },
      ] },
    };
    panel.run.set({ ...run, status: 'waiting', pending: [request] });
    panel.setAnswer(request, 'q1', 'First answer');
    expect(panel.canAnswer(request)).toBe(false);
    panel.setAnswer(request, 'q2', 'Second answer');
    expect(panel.canAnswer(request)).toBe(true);
    const other = { ...request, id: 2 };
    panel.setAnswer(other, 'q1', 'Other request');
    vi.mocked(client.reply).mockRejectedValueOnce(new Error('offline'));
    await panel.respond(request);
    expect(panel.answer(request, 'q1')).toBe('First answer');
    await panel.respond(request);
    expect(client.reply).toHaveBeenLastCalledWith(item.id, {
      request_id: 1, answers: { q1: 'First answer', q2: 'Second answer' },
    });
    expect(panel.answer(request, 'q1')).toBe('');
    expect(panel.answer(request, 'q2')).toBe('');
    expect(panel.answer(other, 'q1')).toBe('Other request');
    panel.run.set({ ...run, id: 'run2', status: 'waiting', pending: [request] });
    expect(panel.answer(other, 'q1')).toBe('');
  });
});
