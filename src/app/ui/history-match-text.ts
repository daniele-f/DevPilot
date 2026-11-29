import { Component, computed, input } from '@angular/core';
import { gitHistoryHighlight } from '../core/git-graph';

@Component({
  selector: 'dp-history-match-text',
  template: `@if (!words().length) {{{ visibleText() }}} @else {
    @for (piece of pieces(); track $index) {@if (piece.matched) {<mark>{{ piece.text }}</mark>} @else {{{ piece.text }}}}
  }`,
  styles: `mark { background: var(--accent); color: var(--bg); border-radius: 2px; }`,
})
export class HistoryMatchText {
  readonly text = input<string | null | undefined>('');
  readonly words = input.required<readonly string[]>();
  readonly start = input(0);
  readonly end = input<number>();
  protected readonly visibleText = computed(() => this.text()?.slice(this.start(), this.end()));
  protected readonly pieces = computed(() => {
    const pieces = gitHistoryHighlight(this.text() ?? '', this.words());
    const start = this.start(), end = this.end() ?? Infinity;
    if (start === 0 && end === Infinity) return pieces;
    // Match the full label first so a search spanning the extension stays highlighted.
    let offset = 0;
    return pieces.flatMap(piece => {
      const from = Math.max(0, start - offset);
      const to = end - offset;
      offset += piece.text.length;
      return to > from && from < piece.text.length ? [{ ...piece, text: piece.text.slice(from, to) }] : [];
    });
  });
}
