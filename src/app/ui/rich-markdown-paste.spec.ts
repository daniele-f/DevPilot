import { Editor } from '@tiptap/core';
import { afterEach, expect, it } from 'vitest';
import { richMarkdownExtensions } from './rich-markdown';
import { pasteMarkdown } from './rich-markdown-paste';

let editor: Editor;
afterEach(() => editor?.destroy());

function mount(content = 'before after') {
  editor = new Editor({ extensions: richMarkdownExtensions(), content, contentType: 'markdown' });
  return editor;
}

it.each([1, 8, 13])('pastes inline without splitting the surrounding paragraph at position %s', position => {
  const editor = mount();
  editor.commands.setTextSelection(position);
  pasteMarkdown(editor, 'pasted');
  const offset = position - 1;
  expect(editor.getMarkdown()).toBe('before after'.slice(0, offset) + 'pasted' + 'before after'.slice(offset));
  expect(editor.state.doc.childCount).toBe(1);
});

it('replaces selected text and preserves inline Markdown formatting', () => {
  const editor = mount();
  editor.commands.setTextSelection({ from: 1, to: 7 });
  pasteMarkdown(editor, '**pasted**');
  expect(editor.getMarkdown()).toBe('**pasted** after');
});

it('keeps internal paragraphs while joining the edges to surrounding text', () => {
  const editor = mount();
  editor.commands.setTextSelection(8);
  pasteMarkdown(editor, 'first\n\nsecond');
  expect(editor.getMarkdown()).toBe('before first\n\nsecondafter');
});

it('preserves internal line breaks in an empty editor', () => {
  const editor = mount('');
  pasteMarkdown(editor, 'first\nsecond');
  expect(editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n', '\n')).toBe('first\nsecond');
});
