import { Component, ViewEncapsulation, computed, inject, input } from '@angular/core';
import { CardReferences } from './card-references';
import { renderNoteMarkdown } from './note-markdown';

@Component({
  selector: 'dp-note-content',
  template: `<div class="note-markdown" [innerHTML]="html()"></div>`,
  styleUrl: './note-content.css',
  // innerHTML nodes lack emulated style attributes; all CSS is host-prefixed.
  encapsulation: ViewEncapsulation.None,
})
export class NoteContent {
  readonly body = input.required<string>();
  private readonly references = inject(CardReferences);
  readonly html = computed(() => this.references.linkHtml(renderNoteMarkdown(this.body()), { titleHints: true }));
}
