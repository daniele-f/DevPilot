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
  template: `<textarea dpRichMarkdown [richMarkdownSeparateImages]="true" [value]="body()"
    [placeholder]="placeholder()" [richMarkdownVisualPlaceholder]="showPreview()"
    (input)="body.set($any($event.target).value)"></textarea><button type="button">Next field</button>`,
})
class TestField {
  readonly body = signal(`Original text.\n\n${firstImage}\n\n${secondImage}`);
  readonly placeholder = signal('');
  readonly showPreview = signal(false);
}

afterEach(() => TestBed.resetTestingModule());

it('keeps focus and caret when a finished attachment upload updates the field', () => {
  const fixture = TestBed.createComponent(TestField);
  const field = fixture.componentInstance;
  field.body.set('Original text.');
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const editable = () => root.querySelector<HTMLElement & { editor: Editor }>('.rich-markdown-input')!;
  editable().editor.commands.setTextSelection(10);
  editable().editor.view.focus();
  expect(root.ownerDocument.activeElement).toBe(editable());

  field.body.set(`Original text.\n\n${firstImage}`);
  fixture.detectChanges();

  expect(root.ownerDocument.activeElement).toBe(editable());
  expect(editable().editor.state.selection.from).toBe(10);
  editable().editor.commands.insertContent('new ');
  expect(field.body()).toBe(`Original new text.\n\n${firstImage}`);
});

it('does not steal focus if the user moves away before the attachment finishes', () => {
  const fixture = TestBed.createComponent(TestField);
  const field = fixture.componentInstance;
  field.body.set('Original text.');
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  root.querySelector<HTMLElement>('.rich-markdown-input')!.focus();
  const nextField = root.querySelector('button')!;
  nextField.focus();

  field.body.set(`Original text.\n\n${firstImage}`);
  fixture.detectChanges();

  expect(root.ownerDocument.activeElement).toBe(nextField);
});

it('shows a live placeholder outside the rich document without filling the draft', () => {
  const fixture = TestBed.createComponent(TestField);
  const field = fixture.componentInstance;
  field.body.set('');
  fixture.detectChanges();
  const preview = () => fixture.nativeElement.querySelector('.rich-markdown-placeholder') as HTMLElement | null;
  expect(preview()).toBeNull();

  field.placeholder.set('Use the compact layout.');
  field.showPreview.set(true);
  fixture.detectChanges();
  const editable = fixture.nativeElement.querySelector('.rich-markdown-input') as HTMLElement & { editor: Editor };
  expect(preview()?.textContent).toBe('Use the compact layout.');
  expect(editable.contains(preview())).toBe(false);
  expect(editable.getAttribute('aria-placeholder')).toBe('Use the compact layout.');
  expect(editable.editor.isEmpty).toBe(true);
  expect(field.body()).toBe('');

  editable.editor.commands.insertContent('My own reply');
  fixture.detectChanges();
  expect(preview()).toBeNull();
  expect(field.body()).toBe('My own reply');
});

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
