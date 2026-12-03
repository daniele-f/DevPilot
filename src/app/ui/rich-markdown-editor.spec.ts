import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Editor } from '@tiptap/core';
import { afterEach, expect, it } from 'vitest';
import { MARKDOWN_RICH_MODE } from './markdown-mode';
import { RichMarkdownEditor } from './rich-markdown-editor';

const firstImage = '![First screenshot](/api/note-images/11111111-1111-1111-1111-111111111111 "Original title")';
const secondImage = '![Second screenshot](/api/note-images/22222222-2222-2222-2222-222222222222)';

@Component({
  imports: [RichMarkdownEditor],
  providers: [{ provide: MARKDOWN_RICH_MODE, useValue: signal(true) }],
  template: `<textarea dpRichMarkdown [richMarkdownSeparateImages]="true" [value]="body()" (input)="body.set($any($event.target).value)"></textarea>`,
})
class TestField {
  readonly body = signal(`Original text.\n\n${firstImage}\n\n${secondImage}`);
}

afterEach(() => TestBed.resetTestingModule());

it('keeps uploaded image references outside the editable document when the text is rewritten or deleted', () => {
  const fixture = TestBed.createComponent(TestField);
  const field = fixture.componentInstance;
  const editor = () => (fixture.nativeElement.querySelector('.rich-markdown-input') as HTMLElement & { editor: Editor }).editor;
  fixture.detectChanges();

  field.body.set(`Rewritten text.\n\n${firstImage}\n\n${secondImage}`);
  fixture.detectChanges();
  expect(editor().getMarkdown()).toBe('Rewritten text.');
  expect(editor().state.doc.childCount).toBe(1);

  editor().chain().selectAll().deleteSelection().run();
  expect(editor().isEmpty).toBe(true);
  expect(field.body()).toBe(`${firstImage}\n\n${secondImage}`);

  field.body.set(secondImage);
  fixture.detectChanges();
  editor().commands.insertContent('New text.');
  expect(field.body()).toBe(`New text.\n\n${secondImage}`);
});
