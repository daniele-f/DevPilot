import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, Injectable, Pipe, PipeTransform, computed, inject, input, signal, untracked } from '@angular/core';
import { Subject } from 'rxjs';
import { Item } from '../core/models';
import { referenceHref, referenceParts } from './card-reference-text';
import { FieldReferenceHit, fieldReferenceAtPoint } from './field-reference-probe';
import { renderInlineMarkdown, renderNoteMarkdown } from './note-markdown';

function markdownPreview(document: Document, text: string, compact = false): HTMLTemplateElement {
  const template = document.createElement('template');
  template.innerHTML = compact ? renderNoteMarkdown(text) : renderInlineMarkdown(text);
  for (const image of Array.from(template.content.querySelectorAll('img'))) {
    image.replaceWith(document.createTextNode(image.getAttribute('alt') || 'Image'));
  }
  for (const caption of Array.from(template.content.querySelectorAll('.note-image-caption'))) caption.remove();
  return template;
}

function unwrapLinks(fragment: DocumentFragment): void {
  for (const anchor of Array.from(fragment.querySelectorAll('a'))) anchor.replaceWith(...Array.from(anchor.childNodes));
}

@Pipe({ name: 'markdownLabel' })
export class MarkdownLabel implements PipeTransform {
  private readonly document = inject(DOCUMENT);

  transform(text: string | null | undefined): string {
    return text ? markdownPreview(this.document, text).content.textContent ?? '' : '';
  }
}

@Injectable({ providedIn: 'root' })
export class CardReferences {
  readonly items = signal<readonly Item[]>([]);
  readonly byNumber = computed(() => new Map(this.items().filter(item => item.card_number).map(item => [item.card_number!, item])));
  readonly numbers = computed(() => new Set(this.byNumber().keys()));
  readonly active = signal<{ number: number; origin: ElementRef<HTMLElement>; rect?: DOMRect } | null>(null);
  readonly preview = computed(() => this.byNumber().get(this.active()?.number ?? 0) ?? null);
  readonly requested = new Subject<Item>();
  private readonly document = inject(DOCUMENT);
  private timer?: ReturnType<typeof setTimeout>;
  private readonly editors = new WeakMap<HTMLElement, (x: number, y: number) => FieldReferenceHit | null>();

  registerEditor(element: HTMLElement, probe: (x: number, y: number) => FieldReferenceHit | null): () => void {
    element.setAttribute('data-card-reference-editor', '');
    this.editors.set(element, probe);
    return () => {
      this.editors.delete(element);
      element.removeAttribute('data-card-reference-editor');
      if (this.active()?.origin.nativeElement === element) this.close();
    };
  }

  openPreview(): void {
    const item = this.preview();
    if (!item) return;
    this.close();
    this.requested.next(item);
  }

  /** Capture before containing cards, rich editors and sheet shortcuts. */
  attach(root: HTMLElement): () => void {
    // CDK portals (including activity details) are outside app-root.
    const surface = this.document;
    let hoverFrame: number | undefined;
    const reference = (event: Event): HTMLAnchorElement | null => {
      const element = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a.dp-card-reference') : null;
      return element && (root.contains(element) || element.closest('.cdk-overlay-container')) ? element : null;
    };
    const numberOf = (link: HTMLAnchorElement) => Number(new URL(link.href).searchParams.get('story'));
    const show = (event: Event) => {
      const link = reference(event);
      if (!link || !this.byNumber().has(numberOf(link))) return;
      this.keepOpen();
      this.show(numberOf(link), link);
    };
    const hover = (event: MouseEvent) => {
      if (hoverFrame !== undefined) { surface.defaultView?.cancelAnimationFrame(hoverFrame); hoverFrame = undefined; }
      const editor = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-card-reference-editor]') : null;
      const probe = editor ? this.editors.get(editor) : null;
      if (editor && probe) {
        const hit = probe(event.clientX, event.clientY);
        if (hit) this.show(hit.number, editor, hit.rect);
        else this.scheduleClose();
        return;
      }
      if (reference(event)) { show(event); return; }
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || !root.contains(field)) return;
      hoverFrame = surface.defaultView?.requestAnimationFrame(() => {
        hoverFrame = undefined;
        if (!field.isConnected) return;
        const hit = fieldReferenceAtPoint(field, this.numbers(), event.clientX, event.clientY);
        if (hit) this.show(hit.number, field, hit.rect);
        else this.scheduleClose();
      });
    };
    const leave = (event: Event) => {
      const link = reference(event);
      const editor = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-card-reference-editor]') : null;
      if (editor && event instanceof MouseEvent && event.relatedTarget instanceof Node && editor.contains(event.relatedTarget)) return;
      const field = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement ? event.target : null;
      if ((!link && !field && !editor) || (event instanceof MouseEvent && event.relatedTarget instanceof Node && link?.contains(event.relatedTarget))) return;
      if (field && hoverFrame !== undefined) { surface.defaultView?.cancelAnimationFrame(hoverFrame); hoverFrame = undefined; }
      this.scheduleClose();
    };
    const activate = (event: Event) => {
      const link = reference(event);
      if (!link) return;
      const item = this.byNumber().get(numberOf(link));
      if (!item) return;
      // Native modified clicks retain the shareable story URL.
      if (event instanceof MouseEvent && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0)) {
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.close();
      this.requested.next(item);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && this.active()) {
        event.preventDefault(); event.stopPropagation(); this.close();
      }
      if (event.key === 'ArrowDown' && this.active() && reference(event)) {
        event.preventDefault(); event.stopPropagation();
        this.document.querySelector<HTMLButtonElement>('#card-reference-preview .card-preview-open')?.focus();
      }
      // Enter on an anchor generates its own click; keep parent buttons quiet.
      if (reference(event) && ['Enter', ' '].includes(event.key)) event.stopPropagation();
    };
    const pointerdown = (event: Event) => { if (reference(event)) event.stopPropagation(); };
    const outside = (event: Event) => {
      if (!reference(event) && !(event.target instanceof Element && event.target.closest('#card-reference-preview'))) this.close();
    };
    const scroll = (event: Event) => {
      if (!(event.target instanceof Element && event.target.closest('#card-reference-preview'))) this.close();
    };
    const resize = () => this.close();
    const input = (event: Event) => { if (event.target === this.active()?.origin.nativeElement) this.close(); };
    surface.addEventListener('click', activate, true);
    surface.addEventListener('click', outside, true);
    surface.addEventListener('scroll', scroll, true);
    surface.defaultView?.addEventListener('resize', resize);
    surface.addEventListener('pointerdown', pointerdown, true);
    surface.addEventListener('mousedown', pointerdown, true);
    surface.addEventListener('touchstart', pointerdown, true);
    surface.addEventListener('mouseover', hover, true);
    surface.addEventListener('mousemove', hover, true);
    surface.addEventListener('input', input, true);
    surface.addEventListener('focusin', show, true);
    surface.addEventListener('mouseout', leave, true);
    surface.addEventListener('focusout', leave, true);
    this.document.addEventListener('keydown', keydown, true);
    return () => {
      surface.removeEventListener('click', activate, true);
      surface.removeEventListener('click', outside, true);
      surface.removeEventListener('scroll', scroll, true);
      surface.defaultView?.removeEventListener('resize', resize);
      surface.removeEventListener('pointerdown', pointerdown, true);
      surface.removeEventListener('mousedown', pointerdown, true);
      surface.removeEventListener('touchstart', pointerdown, true);
      surface.removeEventListener('mouseover', hover, true);
      surface.removeEventListener('mousemove', hover, true);
      surface.removeEventListener('input', input, true);
      if (hoverFrame !== undefined) surface.defaultView?.cancelAnimationFrame(hoverFrame);
      surface.removeEventListener('focusin', show, true);
      surface.removeEventListener('mouseout', leave, true);
      surface.removeEventListener('focusout', leave, true);
      this.document.removeEventListener('keydown', keydown, true);
      this.close();
    };
  }

  keepOpen(): void { clearTimeout(this.timer); }
  private show(number: number, origin: HTMLElement, rect?: DOMRect): void {
    this.keepOpen();
    const active = this.active();
    if (active?.origin.nativeElement === origin && active.number === number && !rect) return;
    this.removeDescription(active?.origin.nativeElement);
    this.active.set({ number, origin: new ElementRef(origin), ...(rect ? { rect } : {}) });
    const descriptions = new Set((origin.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
    descriptions.add('card-reference-preview');
    origin.setAttribute('aria-describedby', [...descriptions].join(' '));
  }
  private removeDescription(origin?: HTMLElement): void {
    if (!origin) return;
    const descriptions = (origin.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(value => value && value !== 'card-reference-preview');
    if (descriptions.length) origin.setAttribute('aria-describedby', descriptions.join(' '));
    else origin.removeAttribute('aria-describedby');
  }
  scheduleClose(): void {
    this.keepOpen();
    this.timer = setTimeout(() => {
      const origin = this.active()?.origin.nativeElement;
      if (this.document.getElementById('card-reference-preview')?.contains(this.document.activeElement)) return;
      if (origin instanceof HTMLInputElement || origin instanceof HTMLTextAreaElement || this.document.activeElement !== origin) this.close();
    }, 150);
  }
  close(): void {
    this.keepOpen();
    const focusedInPreview = this.document.getElementById('card-reference-preview')?.contains(this.document.activeElement);
    if (focusedInPreview) untracked(() => this.active()?.origin.nativeElement.focus({ preventScroll: true }));
    untracked(() => this.removeDescription(this.active()?.origin.nativeElement));
    this.active.set(null);
  }

  /** Input is already safe Markdown HTML. Never modify attributes, anchors or code. */
  linkHtml(html: string, options: { titleHints?: boolean } = {}): string {
    const template = this.document.createElement('template');
    template.innerHTML = html;
    const walker = this.document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      if (node.parentElement?.closest('a, code, pre, script, style, .note-reply-quote')) continue;
      const parts = referenceParts(node.data, this.numbers());
      if (!parts.some(part => part.number)) continue;
      const fragment = this.document.createDocumentFragment();
      for (const part of parts) {
        if (!part.number) { fragment.append(part.text); continue; }
        const link = this.document.createElement('a');
        link.className = 'dp-card-reference';
        link.href = referenceHref(part.number);
        link.textContent = part.text;
        fragment.append(link);
        const title = options.titleHints ? this.byNumber().get(part.number)?.title?.trim() : '';
        if (title) {
          const hint = this.document.createElement('span');
          hint.className = 'card-reference-title';
          const preview = markdownPreview(this.document, title).content;
          unwrapLinks(preview);
          hint.append(preview);
          fragment.append(hint);
        }
      }
      node.replaceWith(fragment);
    }
    return template.innerHTML;
  }
}

@Component({
  selector: 'dp-card-text',
  template: `@if (literal()) {@for (part of parts(); track $index) {@if (part.number) {<a class="dp-card-reference" [href]="href(part.number)">{{part.text}}</a>} @else {{{part.text}}}}} @else {<span class="compact-markdown" [class.multiline]="compact()" [innerHTML]="html()"></span>}`,
  styles: ':host { display: contents; }',
})
export class CardText {
  readonly text = input.required<string>();
  readonly links = input(true);
  readonly compact = input(false);
  readonly literal = input(false);
  private readonly document = inject(DOCUMENT);
  private readonly references = inject(CardReferences);
  readonly html = computed(() => {
    const template = markdownPreview(this.document, this.text(), this.compact());
    // Compact cards can live inside headings or paragraphs. Keep inline HTML,
    // preserving block boundaries without nesting block elements in those hosts.
    for (const block of Array.from(template.content.querySelectorAll('p, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, pre, table, thead, tbody, tr, th, td, hr'))) {
      const span = this.document.createElement('span');
      if (/^H[1-6]$/.test(block.tagName)) span.className = 'compact-markdown-heading';
      if (block.tagName === 'LI') span.append(this.document.createTextNode('• '));
      span.append(...Array.from(block.childNodes));
      if (block.nextElementSibling) span.append(this.document.createElement('br'));
      block.replaceWith(span);
    }
    if (!this.links()) {
      unwrapLinks(template.content);
      return template.innerHTML;
    }
    return this.references.linkHtml(template.innerHTML);
  });
  readonly parts = computed(() => referenceParts(this.text(), this.links() ? this.references.numbers() : new Set()));
  readonly href = referenceHref;
}
