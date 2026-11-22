import { type Editor } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';

export function pasteMarkdown(editor: Editor, text: string): void {
  const document = editor.schema.nodeFromJSON(editor.markdown!.parse(text));
  // A document insertion uses closed blocks and splits the current paragraph.
  // Open the edges like a native paste so they join the surrounding content,
  // while keeping the pasted document's internal paragraphs and formatting.
  const slice = Slice.maxOpen(document.content);
  editor.view.dispatch(editor.state.tr.replaceSelection(slice)
    .scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
}
