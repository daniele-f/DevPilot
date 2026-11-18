import { Component, ViewEncapsulation, computed, input } from '@angular/core';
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
  readonly html = computed(() => renderNoteMarkdown(this.body()));
}
