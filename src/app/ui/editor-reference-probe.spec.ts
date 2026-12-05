import { Editor } from '@tiptap/core';
import { afterEach, expect, it, vi } from 'vitest';
import { editorReferenceAtPoint } from './editor-reference-probe';
import { richMarkdownExtensions } from './rich-markdown';

let editor: Editor | undefined;
afterEach(() => { editor?.destroy(); editor = undefined; vi.restoreAllMocks(); document.body.innerHTML = ''; });

function mount(content: string) {
  const element = document.createElement('div');
  document.body.append(element);
  editor = new Editor({ element, extensions: richMarkdownExtensions(), content, contentType: 'markdown' });
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 3, inside: 0, affinity: 0 });
  const createRange = document.createRange.bind(document);
  // Define an own method even if another spec installed a read-only prototype stub.
  vi.spyOn(document, 'createRange').mockImplementation(() => Object.defineProperty(createRange(), 'getClientRects', {
    value: () => [new DOMRect(10, 10, 100, 20)] as unknown as DOMRectList,
  }));
  return editor;
}

it('resolves a reference split across formatting without changing the editor source', () => {
  const editor = mount('#1000**0027**');
  const source = editor.getMarkdown();
  expect(editorReferenceAtPoint(editor.view, new Set([10000027]), 20, 15)?.number).toBe(10000027);
  expect(editorReferenceAtPoint(editor.view, new Set([10000027]), 200, 15)).toBeNull();
  expect(editor.getMarkdown()).toBe(source);
});

it.each(['`#10000027`', '[#10000027](https://example.com)', '```text\n#10000027\n```'])('preserves code and external links: %s', content => {
  const editor = mount(content);
  expect(editorReferenceAtPoint(editor.view, new Set([10000027]), 20, 15)).toBeNull();
});
