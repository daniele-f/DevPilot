import { referenceParts } from './card-reference-text';

export interface FieldReferenceHit { number: number; rect: DOMRect; }

/** Native fields have no child anchors. Measure an invisible text mirror,
 * without changing the live value, caret, focus or scroll position. */
export function fieldReferenceAtPoint(
  field: HTMLInputElement | HTMLTextAreaElement,
  numbers: ReadonlySet<number>, x: number, y: number,
): FieldReferenceHit | null {
  if (!field.value.includes('#') || !numbers.size || (field instanceof HTMLInputElement && !['text', 'search', 'url'].includes(field.type))) return null;
  const parts = referenceParts(field.value, numbers);
  if (!parts.some(part => part.number)) return null;
  const document = field.ownerDocument, view = document.defaultView;
  if (!view) return null;
  const bounds = field.getBoundingClientRect();
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
  const style = view.getComputedStyle(field);
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  for (const property of ['font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'line-height', 'letter-spacing', 'word-spacing', 'text-indent', 'text-align', 'text-transform', 'tab-size', 'direction', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width']) {
    mirror.style.setProperty(property, style.getPropertyValue(property));
  }
  Object.assign(mirror.style, {
    position: 'fixed', visibility: 'hidden', pointerEvents: 'none', boxSizing: 'border-box',
    left: `${bounds.left}px`, top: `${bounds.top}px`, width: `${bounds.width}px`, height: `${bounds.height}px`,
    margin: '0', borderStyle: 'solid', overflow: 'hidden',
  });
  const content = document.createElement('div');
  if (field instanceof HTMLInputElement) {
    mirror.style.display = 'flex';
    mirror.style.alignItems = 'center';
    content.style.flex = '0 0 auto';
    content.style.whiteSpace = 'pre';
  } else {
    content.style.whiteSpace = field.wrap === 'off' ? 'pre' : 'pre-wrap';
    content.style.overflowWrap = 'break-word';
    content.style.wordBreak = style.wordBreak;
    content.style.width = `${field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)}px`;
  }
  const references: { number: number; span: HTMLSpanElement }[] = [];
  for (const part of parts) {
    if (!part.number) { content.append(part.text); continue; }
    const span = document.createElement('span');
    span.textContent = part.text;
    references.push({ number: part.number, span });
    content.append(span);
  }
  mirror.append(content);
  document.body.append(mirror);
  try {
    mirror.scrollTop = field.scrollTop;
    mirror.scrollLeft = field.scrollLeft;
    for (const reference of references) {
      for (const rect of Array.from(reference.span.getClientRects())) {
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return { number: reference.number, rect };
      }
    }
    return null;
  } finally { mirror.remove(); }
}
