import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, Injectable, computed, inject, input, signal, untracked } from '@angular/core';
import { Subject } from 'rxjs';
import { Item } from '../core/models';
import { referenceHref, referenceParts } from './card-reference-text';

@Injectable({ providedIn: 'root' })
export class CardReferences {
  readonly items = signal<readonly Item[]>([]);
  readonly byNumber = computed(() => new Map(this.items().filter(item => item.card_number).map(item => [item.card_number!, item])));
  readonly numbers = computed(() => new Set(this.byNumber().keys()));
  readonly active = signal<{ number: number; origin: ElementRef<HTMLElement> } | null>(null);
  readonly preview = computed(() => this.byNumber().get(this.active()?.number ?? 0) ?? null);
  readonly requested = new Subject<Item>();
  private readonly document = inject(DOCUMENT);
  private timer?: ReturnType<typeof setTimeout>;

  /** Capture before containing cards, rich editors and sheet shortcuts. */
  attach(root: HTMLElement): () => void {
    // CDK portals (including activity details) are outside app-root.
    const surface = this.document;
    const reference = (event: Event): HTMLAnchorElement | null => {
      const element = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a.dp-card-reference') : null;
      return element && (root.contains(element) || element.closest('.cdk-overlay-container')) ? element : null;
    };
    const numberOf = (link: HTMLAnchorElement) => Number(new URL(link.href).searchParams.get('story'));
    const show = (event: Event) => {
      const link = reference(event);
      if (!link || !this.byNumber().has(numberOf(link))) return;
      this.keepOpen();
      if (this.active()?.origin.nativeElement === link) return;
      this.active()?.origin.nativeElement.removeAttribute('aria-describedby');
      this.active.set({ number: numberOf(link), origin: new ElementRef(link) });
      link.setAttribute('aria-describedby', 'card-reference-preview');
    };
    const leave = (event: Event) => {
      const link = reference(event);
      if (!link || (event instanceof MouseEvent && event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) return;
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
    surface.addEventListener('click', activate, true);
    surface.addEventListener('click', outside, true);
    surface.addEventListener('scroll', scroll, true);
    surface.defaultView?.addEventListener('resize', resize);
    surface.addEventListener('pointerdown', pointerdown, true);
    surface.addEventListener('mousedown', pointerdown, true);
    surface.addEventListener('touchstart', pointerdown, true);
    surface.addEventListener('mouseover', show, true);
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
      surface.removeEventListener('mouseover', show, true);
      surface.removeEventListener('focusin', show, true);
      surface.removeEventListener('mouseout', leave, true);
      surface.removeEventListener('focusout', leave, true);
      this.document.removeEventListener('keydown', keydown, true);
      this.close();
    };
  }

  keepOpen(): void { clearTimeout(this.timer); }
  scheduleClose(): void {
    this.keepOpen();
    this.timer = setTimeout(() => {
      if (this.document.activeElement !== this.active()?.origin.nativeElement) this.close();
    }, 150);
  }
  close(): void {
    this.keepOpen();
    untracked(() => this.active()?.origin.nativeElement.removeAttribute('aria-describedby'));
    this.active.set(null);
  }

  /** Input is already safe Markdown HTML. Never modify attributes, anchors or code. */
  linkHtml(html: string): string {
    const template = this.document.createElement('template');
    template.innerHTML = html;
    const walker = this.document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      if (node.parentElement?.closest('a, code, pre, script, style')) continue;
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
      }
      node.replaceWith(fragment);
    }
    return template.innerHTML;
  }
}

@Component({
  selector: 'dp-card-text',
  template: `@for (part of parts(); track $index) {@if (part.number) {<a class="dp-card-reference" [href]="href(part.number)">{{part.text}}</a>} @else {{{part.text}}}}`,
  styles: ':host { display: contents; }',
})
export class CardText {
  readonly text = input.required<string>();
  readonly links = input(true);
  private readonly references = inject(CardReferences);
  readonly parts = computed(() => referenceParts(this.text(), this.links() ? this.references.numbers() : new Set()));
  readonly href = referenceHref;
}
