import { Component, DestroyRef, ElementRef, ViewEncapsulation, afterEveryRender, computed, inject, input } from '@angular/core';
import { CardReferences } from './card-references';
import { SettingsPreferences } from '../core/settings-preferences';
import { renderNoteMarkdown, type QuoteSource } from './note-markdown';
import { formatImageSize } from './image-size';

const noteHighlights = new WeakMap<HTMLElement, Animation>();

export function jumpToNote(note: HTMLElement): void {
  note.scrollIntoView({ block: 'center' });
  note.focus({ preventScroll: true });
  noteHighlights.get(note)?.cancel();
  const border = { boxShadow: 'inset 0 0 0 2px #808080' };
  noteHighlights.set(note, note.animate([border, border], 3000));
}

@Component({
  selector: 'dp-note-content',
  template: `<div class="note-markdown" [innerHTML]="html()"></div>`,
  host: { '[class.note-quote-preview]': 'quotePreview()' },
  styleUrl: './note-content.css',
  // innerHTML nodes lack emulated style attributes; all CSS is host-prefixed.
  encapsulation: ViewEncapsulation.None,
})
export class NoteContent {
  readonly body = input.required<string>();
  readonly quotePreview = input(false);
  readonly quoteSources = input<ReadonlyMap<string, QuoteSource>>();
  private readonly references = inject(CardReferences);
  private readonly timestampFormats = inject(SettingsPreferences).timestampFormats;
  readonly html = computed(() => {
    const preview = this.quotePreview();
    const html = renderNoteMarkdown(this.body(), {
      preview, sources: this.quoteSources(), timestampFormat: timestamp => this.timestampFormats(timestamp).dateTime,
    });
    return preview ? html : this.references.linkHtml(html, { titleHints: true });
  });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private renderedHtml?: string;
  private metadataRequest?: AbortController;

  constructor() {
    afterEveryRender(() => {
      const html = this.html();
      if (html === this.renderedHtml) return;
      this.renderedHtml = html;
      this.metadataRequest?.abort();
      const controller = this.metadataRequest = new AbortController();
      for (const link of Array.from(this.host.querySelectorAll<HTMLAnchorElement>('a.note-image-link'))) {
        const path = link.getAttribute('href');
        if (!path || !/^\/api\/note-images\/[a-f0-9-]{36}$/.test(path)) continue;
        const caption = link.nextElementSibling;
        if (!caption?.classList.contains('note-image-caption')) continue;
        // HEAD returns the original file size without downloading image bytes.
        // Existing notes gain size captions without rewriting their Markdown.
        void fetch(path, { method: 'HEAD', signal: controller.signal }).then(response => {
          const size = Number(response.headers.get('content-length'));
          if (response.ok && size > 0 && size <= 5242880 && !controller.signal.aborted && caption.isConnected) {
            caption.append(this.host.ownerDocument.createTextNode(` · ${formatImageSize(size)}`));
          }
        }).catch(() => { /* Keep the note readable if metadata is unavailable. */ });
      }
    });
    inject(DestroyRef).onDestroy(() => this.metadataRequest?.abort());
  }
}
