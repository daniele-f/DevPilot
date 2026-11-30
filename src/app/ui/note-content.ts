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
      deferImages: true, preview, sources: this.quoteSources(), timestampFormat: timestamp => this.timestampFormats(timestamp).dateTime,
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
        const image = link.querySelector('img');
        if (!image) continue;
        const request = new AbortController();
        const abort = () => request.abort();
        controller.signal.addEventListener('abort', abort, { once: true });
        const timeout = setTimeout(abort, 5000);
        // Reserve the actual aspect ratio before assigning src. Metadata comes
        // from stored bytes, so existing Markdown doesn't need to be rewritten.
        void fetch(path, { method: 'HEAD', signal: request.signal }).then(response => {
          if (!response.ok || controller.signal.aborted || !image.isConnected) return;
          const width = Number(response.headers.get('x-image-width'));
          const height = Number(response.headers.get('x-image-height'));
          if ([width, height].every(value => Number.isInteger(value) && value > 0 && value <= 100000)) {
            image.width = width;
            image.height = height;
          }
          const size = Number(response.headers.get('content-length'));
          if (size > 0 && size <= 5242880 && caption.isConnected) {
            caption.append(this.host.ownerDocument.createTextNode(` · ${formatImageSize(size)}`));
          }
        }).catch(() => { /* Still show the image when metadata is unavailable. */ }).finally(() => {
          clearTimeout(timeout);
          controller.signal.removeEventListener('abort', abort);
          if (controller.signal.aborted || !image.isConnected) return;
          const rect = link.getBoundingClientRect();
          image.loading = rect.top < window.innerHeight && rect.bottom >= 0 ? 'eager' : 'lazy';
          image.decoding = 'async';
          image.src = path;
        });
      }
    });
    inject(DestroyRef).onDestroy(() => this.metadataRequest?.abort());
  }
}
