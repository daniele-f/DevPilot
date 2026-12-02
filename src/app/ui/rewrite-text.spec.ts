import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { CODEX_RUNS } from '../core/codex-runs';
import { RewriteText } from './rewrite-text';

const firstImage = '![First screenshot](/api/note-images/11111111-1111-1111-1111-111111111111 "Original title")';
const secondImage = '![Second screenshot](/api/note-images/22222222-2222-2222-2222-222222222222)';

function setup(text: string, suggested: string) {
  const rewrite = vi.fn(async () => ({ text: suggested }));
  TestBed.configureTestingModule({ providers: [{ provide: CODEX_RUNS, useValue: { rewrite } }] });
  const fixture = TestBed.createComponent(RewriteText);
  fixture.componentRef.setInput('projectId', 'project');
  fixture.componentRef.setInput('field', 'note');
  fixture.componentRef.setInput('label', 'note');
  fixture.componentRef.setInput('text', text);
  fixture.detectChanges();
  const accepted = vi.fn();
  fixture.componentInstance.accepted.subscribe(accepted);
  return { fixture, editor: fixture.componentInstance, rewrite, accepted };
}

afterEach(() => TestBed.resetTestingModule());

it('sends and previews only the prose and restores the original attachment references on acceptance', async () => {
  const { editor, rewrite, accepted } = setup(
    `${firstImage}\n\nOriginal text.\n\n${secondImage}`,
    `${secondImage}\n\nRewritten text.`,
  );
  await editor.rewrite();
  expect(rewrite).toHaveBeenCalledWith('project', 'note', 'Original text.', expect.any(AbortSignal), expect.any(String), false);
  expect(editor.suggestion()?.text).toBe('Rewritten text.');
  editor.accept();
  expect(accepted).toHaveBeenCalledExactlyOnceWith(`Rewritten text.\n\n${firstImage}\n\n${secondImage}`);
});

it('does not request a rewrite for an attachment-only draft', async () => {
  const { editor, rewrite } = setup(`${firstImage}\n\n${secondImage}`, 'Rewritten text.');
  await editor.rewrite();
  expect(rewrite).not.toHaveBeenCalled();
});

it('does not apply a suggestion if an attachment was removed while the request was in flight', async () => {
  const { editor, fixture, accepted } = setup(`Original text.\n\n${firstImage}`, 'Rewritten text.');
  const pending = editor.rewrite();
  fixture.componentRef.setInput('text', 'Original text.');
  await pending;
  expect(editor.stale()).toBe(true);
  editor.accept();
  expect(accepted).not.toHaveBeenCalled();
});

it('replaces text in drafts without attachments', async () => {
  const { editor, accepted } = setup('Original text.', 'Rewritten text.');
  await editor.rewrite();
  editor.accept();
  expect(accepted).toHaveBeenCalledExactlyOnceWith('Rewritten text.');
});
