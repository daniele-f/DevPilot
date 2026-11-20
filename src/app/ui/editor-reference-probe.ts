import { EditorView } from '@tiptap/pm/view';
import { FieldReferenceHit } from './field-reference-probe';
import { referenceParts } from './card-reference-text';

/** Resolve the editor's text at the pointer, including references split by marks.
 * Decoration wrappers are presentation, not a reliable source of editor state. */
export function editorReferenceAtPoint(view: EditorView, numbers: ReadonlySet<number>, x: number, y: number): FieldReferenceHit | null {
  const hit = view.posAtCoords({ left: x, top: y });
  if (!hit) return null;
  const position = view.state.doc.resolve(hit.pos);
  if (!position.parent.isTextblock || position.parent.type.spec.code) return null;
  const text = position.parent.textBetween(0, position.parent.content.size, '', '\ufffc');
  let offset = 0;
  for (const part of referenceParts(text, numbers)) {
    const start = offset;
    offset += part.text.length;
    if (!part.number || position.parentOffset < start || position.parentOffset > offset) continue;
    const from = position.start() + start, to = position.start() + offset;
    let protectedText = false;
    view.state.doc.nodesBetween(from, to, node => {
      if (node.marks.some(mark => {
        if (mark.type.name === 'code') return true;
        if (mark.type.name !== 'link') return false;
        try {
          const url = new URL(String(mark.attrs['href']), view.dom.ownerDocument.location.href);
          return url.origin !== view.dom.ownerDocument.location.origin || url.pathname !== view.dom.ownerDocument.location.pathname || Number(url.searchParams.get('story')) !== part.number;
        } catch { return true; }
      })) protectedText = true;
    });
    if (protectedText) return null;
    const first = view.domAtPos(from), last = view.domAtPos(to);
    const range = view.dom.ownerDocument.createRange();
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset);
    for (const rect of Array.from(range.getClientRects())) {
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return { number: part.number, rect };
    }
  }
  return null;
}
