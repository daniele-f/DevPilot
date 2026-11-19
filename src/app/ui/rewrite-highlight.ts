import { Component, computed, input } from '@angular/core';
import { rewriteDiff } from './rewrite-diff';

@Component({
  selector: 'dp-rewrite-highlight',
  template: `@for (part of segments(); track $index) {@if (part.changed) {<mark>{{part.text}}</mark>} @else {{{part.text}}}}`,
  styles: `
    :host { white-space: pre-wrap; }
    mark { color: inherit; background: color-mix(in srgb, var(--ai-author) 22%, var(--input)); border-radius: 2px; font-weight: 600; }
  `,
})
export class RewriteHighlight {
  readonly original = input.required<string>();
  readonly text = input.required<string>();
  readonly highlightAll = input(false);
  readonly segments = computed(() => this.highlightAll()
    ? [{ text: this.text(), changed: true }]
    : rewriteDiff(this.original(), this.text()));
}
