import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { AUTH } from '../core/auth';
import { PREVIEW_CHECKLIST, PREVIEW_CONTEXT, PreviewChecklistValue } from '../core/preview-context';
import { PreviewChecklist } from './preview-checklist';

const showPopoverDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'showPopover');
afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (showPopoverDescriptor) Object.defineProperty(HTMLElement.prototype, 'showPopover', showPopoverDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const initial: PreviewChecklistValue = {
  revision: 'initial', criteria: [{ text: 'First', completed: false }, { text: 'Second', completed: false }],
};

async function setup() {
  Object.defineProperty(HTMLElement.prototype, 'showPopover', { configurable: true, value: vi.fn() });
  const first = deferred<PreviewChecklistValue>();
  const second = deferred<PreviewChecklistValue>();
  const update = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const read = vi.fn().mockResolvedValue(initial);
  const context = signal({ cardNumber: 1, cardTitle: 'Source', mainUrl: 'http://localhost' });
  TestBed.configureTestingModule({ imports: [PreviewChecklist], providers: [
    { provide: AUTH, useValue: { user: signal(null) } },
    { provide: PREVIEW_CONTEXT, useValue: context },
    { provide: PREVIEW_CHECKLIST, useValue: { read, update } },
  ] });
  const fixture = TestBed.createComponent(PreviewChecklist);
  fixture.detectChanges();
  await fixture.whenStable();
  const toggle = (index: number, completed: boolean) => fixture.componentInstance.toggle(index, {
    target: { checked: completed },
  } as unknown as Event);
  return { fixture, panel: fixture.componentInstance, first, second, read, update, toggle, context };
}

it('does not show a spinner for saves that finish within 250 ms', async () => {
  const { fixture, first, toggle } = await setup();
  vi.useFakeTimers();
  const saving = toggle(0, true);
  await vi.advanceTimersByTimeAsync(249);
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('.save-spinner')).toBeNull();
  first.resolve({ revision: 'saved', criteria: [{ ...initial.criteria[0], completed: true }, initial.criteria[1]] });
  await saving;
  await vi.advanceTimersByTimeAsync(1);
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('.save-spinner')).toBeNull();
});

it('shows the spinner after 250 ms through queued requests and hides it on failure', async () => {
  const { fixture, first, second, toggle } = await setup();
  vi.useFakeTimers();
  const saving = toggle(0, true);
  await toggle(1, true);
  await vi.advanceTimersByTimeAsync(250);
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('.heading .save-spinner')).not.toBeNull();
  first.resolve({ revision: 'first', criteria: [{ ...initial.criteria[0], completed: true }, initial.criteria[1]] });
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('.save-spinner')).not.toBeNull();
  second.reject(new Error('offline'));
  await saving;
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('.save-spinner')).toBeNull();
  expect(fixture.nativeElement.textContent).toContain('Could not save');
});

it('queues the latest choices during saving and uses each confirmed revision', async () => {
  const { fixture, panel, first, second, update, toggle } = await setup();
  const saving = toggle(0, true);
  await toggle(1, true);
  await toggle(0, false);
  await toggle(0, true);
  await toggle(0, false);
  fixture.detectChanges();
  expect(Array.from(fixture.nativeElement.querySelectorAll('input')).every(input => !(input as HTMLInputElement).disabled)).toBe(true);
  expect(fixture.nativeElement.textContent).not.toContain('Saving to main project');
  expect(panel.value()!.criteria.map(entry => entry.completed)).toEqual([false, true]);
  expect(update).toHaveBeenCalledTimes(1);
  first.resolve({ revision: 'first', criteria: [
    { text: 'First', completed: true, checked_by: 'user' }, initial.criteria[1],
  ] });
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(panel.value()!.criteria.map(entry => entry.completed)).toEqual([false, true]);
  expect(update.mock.calls[1][0].revision).toBe('first');
  // The repeated first checkbox is coalesced to its final unchecked choice.
  second.resolve({ revision: 'second', criteria: initial.criteria });
  update.mockResolvedValue({ revision: 'third', criteria: [initial.criteria[0],
    { text: 'Second', completed: true, checked_by: 'user' },
  ] });
  await saving;
  expect(update.mock.calls.map(call => call[0])).toEqual([
    { index: 0, completed: true, revision: 'initial' },
    { index: 0, completed: false, revision: 'first' },
    { index: 1, completed: true, revision: 'second' },
  ]);
  expect(panel.completed()).toBe(1);
});

it('retains queued choices on failure and retries against a fresh source revision', async () => {
  const { panel, first, update, read, toggle } = await setup();
  const saving = toggle(0, true);
  await toggle(1, true);
  first.reject(new Error('offline'));
  await saving;
  expect(panel.saveError()).not.toBe('');
  expect(panel.value()!.criteria.every(entry => entry.completed)).toBe(true);
  read.mockResolvedValue({ ...initial, revision: 'fresh' });
  update.mockReset().mockImplementation(async change => ({ revision: 'saved', criteria:
    initial.criteria.map((entry, index) => ({ ...entry, completed: index === 0 || change.index === 1,
      ...(index === 0 || change.index === 1 ? { checked_by: 'user' as const } : {}) })),
  }));
  await panel.retrySave();
  expect(update.mock.calls[0][0].revision).toBe('fresh');
  expect(panel.saveError()).toBe('');
  expect(panel.completed()).toBe(2);
});

it('does not apply queued indices to a reordered source checklist on retry', async () => {
  const { panel, first, update, read, toggle } = await setup();
  const saving = toggle(0, true);
  first.reject(new Error('conflict'));
  await saving;
  read.mockResolvedValue({ revision: 'reordered', criteria: [...initial.criteria].reverse() });
  await panel.retrySave();
  expect(update).toHaveBeenCalledTimes(1);
  expect(panel.value()!.revision).toBe('reordered');
  expect(panel.saveError()).toContain('changed');
});

it('does not let polling overwrite pending choices', async () => {
  const { panel, first, read, toggle } = await setup();
  const saving = toggle(0, true);
  const reads = read.mock.calls.length;
  await panel.refresh();
  expect(read).toHaveBeenCalledTimes(reads);
  expect(panel.value()!.criteria[0].completed).toBe(true);
  first.resolve({ revision: 'saved', criteria: [
    { ...initial.criteria[0], completed: true, checked_by: 'user' }, initial.criteria[1],
  ] });
  await saving;
});

it('ignores an old save response and queued changes after switching previews', async () => {
  const { fixture, panel, first, update, toggle, context } = await setup();
  const saving = toggle(0, true);
  await toggle(1, true);
  context.set({ cardNumber: 2, cardTitle: 'Other source', mainUrl: 'http://localhost' });
  await fixture.whenStable();
  first.resolve({ revision: 'obsolete', criteria: initial.criteria.map(entry => ({ ...entry, completed: true })) });
  await saving;
  expect(update).toHaveBeenCalledTimes(1);
  expect(panel.value()).toEqual(initial);
  expect(panel.saving()).toBe(false);
});
