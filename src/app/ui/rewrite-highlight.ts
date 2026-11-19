import { Component, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { rewriteDiff } from './rewrite-diff';
import { CardReferences } from './card-references';
import { referenceHref, referenceParts } from './card-reference-text';

@Component({
  selector: 'dp-rewrite-highlight',
  imports: [NgTemplateOutlet],
  template: `
    @for (part of parts(); track $index) {
      @if (part.number) {<a class="dp-card-reference" [href]="href(part.number)"><ng-container [ngTemplateOutlet]="content" [ngTemplateOutletContext]="{ $implicit: part.pieces }" /></a>}
      @else {<ng-container [ngTemplateOutlet]="content" [ngTemplateOutletContext]="{ $implicit: part.pieces }" />}
    }
    <ng-template #content let-pieces>@for (piece of pieces; track $index) {@if (piece.changed) {<mark>{{piece.text}}</mark>} @else {{{piece.text}}}}</ng-template>
  `,
  styles: `
    :host { white-space: pre-wrap; }
    mark { color: inherit; background: color-mix(in srgb, var(--ai-author) 22%, var(--input)); border-radius: 2px; font-weight: 600; }
  `,
})
export class RewriteHighlight {
  private readonly references = inject(CardReferences);
  readonly href = referenceHref;
  readonly original = input.required<string>();
  readonly text = input.required<string>();
  readonly highlightAll = input(false);
  readonly segments = computed(() => this.highlightAll()
    ? [{ text: this.text(), changed: true }]
    : rewriteDiff(this.original(), this.text()));
  readonly parts = computed(() => {
    let offset = 0;
    const segments = this.segments().map(segment => {
      const start = offset;
      offset += segment.text.length;
      return { ...segment, start, end: offset };
    });
    offset = 0;
    let segmentIndex = 0;
    return referenceParts(this.text(), this.references.numbers()).map(part => {
      const start = offset;
      offset += part.text.length;
      while (segmentIndex < segments.length && segments[segmentIndex].end <= start) segmentIndex++;
      const pieces = [];
      for (let index = segmentIndex; index < segments.length && segments[index].start < offset; index++) {
        const segment = segments[index];
        pieces.push({ changed: segment.changed, text: segment.text.slice(Math.max(0, start - segment.start), Math.min(segment.text.length, offset - segment.start)) });
      }
      return { ...part, pieces };
    });
  });
}
