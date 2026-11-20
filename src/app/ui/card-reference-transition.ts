import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

interface CardSnapshot { layer: HTMLElement; sheet: HTMLElement; }

/** One live editor, with inert visual history underneath linked cards. */
@Injectable({ providedIn: 'root' })
export class CardReferenceTransition {
  private readonly document = inject(DOCUMENT);
  private motion?: CardSnapshot;
  private readonly animations = new Set<Animation>();
  private readonly origins = new Map<HTMLElement, string>();
  private readonly underlays: (CardSnapshot | null)[] = [];
  private returning = false;
  private generation = 0;

  async run(direction: 'forward' | 'back', source: HTMLElement | null, render: () => Promise<HTMLElement | null>, options: { stacked?: boolean } = {}): Promise<void> {
    this.cancel();
    const generation = this.generation;
    const reduced = this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const layered = direction === 'forward' && !!options.stacked && !!source?.classList.contains('item-sheet-fullscreen');
    // Keep visual history in either mode, including reduced motion, so the
    // entire chain can later switch between fullscreen and side-panel layouts.
    const copy = source ? this.snapshot(source, direction) : null;
    this.motion = copy ?? undefined;
    let promotion: Keyframe[] | null = null;
    let expandedBounds: DOMRect | null = null;
    if (direction === 'forward' && copy && source && (layered || !source.classList.contains('item-sheet-fullscreen'))) {
      const before = source.getBoundingClientRect();
      const wasSmaller = copy.sheet.classList.contains('item-sheet-stacked');
      copy.sheet.classList.remove('item-sheet-stacked');
      copy.sheet.classList.add('item-sheet-side-parent');
      const after = copy.sheet.getBoundingClientRect();
      expandedBounds = after;
      if ((wasSmaller || !source.classList.contains('item-sheet-fullscreen')) && !reduced && after.width && after.height) {
        if (!source.classList.contains('item-sheet-fullscreen')) {
          copy.sheet.style.width = `${before.width}px`;
          promotion = [{ width: `${before.width}px` }, { width: `${after.width}px` }];
        } else {
          const transform = `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width}, ${before.height / after.height})`;
          copy.sheet.style.transformOrigin = 'top left';
          copy.sheet.style.transform = transform;
          promotion = [{ transform }, { transform: 'none' }];
        }
      }
    }
    // Measure before render: returning to the first card removes the live
    // child marker that makes the retained parent visible.
    const parentBounds = direction === 'back' ? this.underlays.at(-1)?.sheet.getBoundingClientRect() : null;
    try {
      const target = await render();
      if (generation !== this.generation) return;
      if (direction === 'back') {
        // The returning card becomes the small active card again; reveal its parent.
        this.returning = true;
        this.refreshUnderlay();
      }
      const moving = direction === 'back' ? copy?.sheet : target;
      const motions: Promise<unknown>[] = [];
      if (!reduced && moving?.animate) {
        const rect = moving.getBoundingClientRect();
        const enteringBounds = direction === 'forward' && target?.classList.contains('item-sheet-stacked') ? expandedBounds : null;
        const distance = (this.document.defaultView?.innerWidth ?? rect.right) - Math.min(rect.left, enteringBounds?.left ?? rect.left) + 16;
        const enteringTransform = enteringBounds ? this.fitTransform(enteringBounds, rect, distance) : `translateX(${distance}px)`;
        if (enteringBounds) this.useTopLeftOrigin(moving);
        const frames = [{ transform: enteringTransform }, { transform: 'translateX(0)' }];
        motions.push(this.animate(moving, direction === 'forward' ? frames : [...frames].reverse()));
        // Counter the incoming sheet's slide so its external controls only
        // travel the small stack offset instead of sweeping across the board.
        if (target && !target.classList.contains('item-sheet-fullscreen') &&
            this.document.defaultView?.matchMedia?.('(min-width: 761px)').matches) {
          const controls = target.querySelector<HTMLElement>('.card-side-controls');
          if (controls) {
            const sourceOffset = source?.classList.contains('item-sheet-reference-child') ? -24 : 0;
            const targetOffset = target.classList.contains('item-sheet-reference-child') ? -24 : 0;
            const resize = direction === 'back' && parentBounds ? parentBounds.width - target.getBoundingClientRect().width : 0;
            const start = sourceOffset - targetOffset + resize - (direction === 'forward' ? distance : 0);
            motions.push(this.animate(controls, [
              { transform: `translate(${start}px, -50%)` },
              { transform: 'translate(0, -50%)' },
            ]));
          }
        }
        if (promotion && copy) motions.push(this.animate(copy.sheet, promotion));
        if (direction === 'back' && target?.animate && (target.classList.contains('item-sheet-stacked') || !target.classList.contains('item-sheet-fullscreen')) && parentBounds?.width && parentBounds.height) {
          if (!target.classList.contains('item-sheet-fullscreen')) {
            motions.push(this.animate(target, [
              { width: `${parentBounds.width}px` },
              { width: `${target.getBoundingClientRect().width}px` },
            ]));
          } else {
            this.useTopLeftOrigin(target);
            motions.push(this.animate(target, [
              { transform: this.fitTransform(parentBounds, target.getBoundingClientRect()) },
              { transform: 'none' },
            ]));
          }
        }
      }
      await Promise.all(motions);
      if (generation !== this.generation) return;
      if (direction === 'back') this.underlays.pop()?.layer.remove();
      else if (source) {
        if (copy && target) {
          copy.layer.className = 'card-transition-layer card-transition-underlay';
          copy.sheet.style.transform = '';
          copy.sheet.style.transformOrigin = '';
          copy.sheet.style.width = '';
          copy.sheet.classList.add('item-sheet-side-parent');
          this.underlays.push(copy);
          this.motion = undefined;
        } else this.underlays.push(null);
        // Match App's bounded reference history.
        if (this.underlays.length > 50) this.underlays.shift()?.layer.remove();
      }
    } finally {
      if (generation === this.generation) this.cancel();
    }
  }

  private async animate(sheet: HTMLElement, frames: Keyframe[]): Promise<void> {
    const animation = sheet.animate(frames, { duration: 240, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' });
    this.animations.add(animation);
    try { await animation.finished; } catch { /* Explicit navigation can cancel motion. */ }
  }
  private fitTransform(from: DOMRect, to: DOMRect, slide = 0): string {
    if (!to.width || !to.height) return `translateX(${slide}px)`;
    return `translate(${from.left - to.left + slide}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
  }
  private useTopLeftOrigin(sheet: HTMLElement): void {
    if (!this.origins.has(sheet)) this.origins.set(sheet, sheet.style.transformOrigin);
    sheet.style.transformOrigin = 'top left';
  }

  cancel(): void {
    this.generation++;
    for (const animation of this.animations) animation.cancel();
    this.animations.clear();
    for (const [sheet, origin] of this.origins) sheet.style.transformOrigin = origin;
    this.origins.clear();
    this.motion?.layer.remove();
    this.motion = undefined;
    this.returning = false;
    this.refreshUnderlay();
  }

  clear(): void {
    this.cancel();
    for (const snapshot of this.underlays) snapshot?.layer.remove();
    this.underlays.length = 0;
  }
  setFullscreenMode(fullscreen: boolean): void {
    for (const snapshot of this.underlays) {
      snapshot?.sheet.classList.toggle('item-sheet-fullscreen', fullscreen);
      snapshot?.sheet.classList.remove('item-sheet-stacked');
      snapshot?.sheet.classList.add('item-sheet-side-parent');
    }
  }

  private refreshUnderlay(): void {
    const activeIndex = this.underlays.length - (this.returning ? 2 : 1);
    this.underlays.forEach((snapshot, index) => snapshot?.layer.classList.toggle('card-underlay-active', index === activeIndex));
  }

  private snapshot(source: HTMLElement, direction: 'forward' | 'back'): CardSnapshot {
    const layer = this.document.createElement('div');
    layer.className = `card-transition-layer card-transition-${direction}`;
    layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    const copy = source.cloneNode(true) as HTMLElement;
    copy.removeAttribute('id');
    copy.removeAttribute('role');
    copy.removeAttribute('aria-modal');
    for (const element of Array.from(copy.querySelectorAll('[id]'))) element.removeAttribute('id');
    const originalFields = source.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea');
    copy.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea').forEach((field, index) => { field.value = originalFields[index].value; });
    layer.append(copy);
    this.document.body.append(layer);
    const originals = [source, ...Array.from(source.querySelectorAll<HTMLElement>('*'))];
    const copies = [copy, ...Array.from(copy.querySelectorAll<HTMLElement>('*'))];
    originals.forEach((element, index) => {
      if (element.scrollTop || element.scrollLeft) {
        copies[index].scrollTop = element.scrollTop;
        copies[index].scrollLeft = element.scrollLeft;
      }
    });
    return { layer, sheet: copy };
  }
}
