import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { ImageDrafts } from '../core/image-drafts';
import { REPOSITORY } from '../core/repository';
import { CodexMessageField } from './codex-message-field';

it('does not send a reply on Enter alone, even when a suggestion was offered', async () => {
  TestBed.configureTestingModule({ providers: [
    { provide: REPOSITORY, useValue: {} },
    { provide: ImageDrafts, useValue: { key: () => 'reply', load: async () => undefined } },
  ] });
  const fixture = TestBed.createComponent(CodexMessageField);
  for (const [name, value] of Object.entries({
    projectId: 'project', context: 'reply', fieldId: 'reply', label: 'Reply to Codex',
    text: 'Edited reply.', suggestedReply: 'Suggested reply.',
  })) fixture.componentRef.setInput(name, value);
  const send = vi.fn();
  fixture.componentInstance.confirm.subscribe(send);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();

  const editor: HTMLElement = fixture.nativeElement.querySelector('.rich-markdown-input');
  editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(send).not.toHaveBeenCalled();
  expect(editor.getAttribute('aria-keyshortcuts')).toBe('Control+Enter');

  editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
  expect(send).toHaveBeenCalledTimes(1);
});
