import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

interface CardSnapshot { layer: HTMLElement; sheet: HTMLElement; }

/** One live editor, with inert visual history underneath linked cards. */
@Injectable({ providedIn: 'root' })
export class CardReferenceTransition {
  private readonly document = inject(DOCUMENT);
  private motion?: CardSnapshot;
  private readonly animations = new Set<Animation>();
  private readonly underlays: (CardSnapshot | null)[] = [];
  private returning = false;
  private generation = 0;

  async run(direction: 'forward' | 'back', source: HTMLElement | null, render: () => Promise<HTMLElement | null>): Promise<void> {
    this.cancel();
    const generation = this.generation;
    const reduced = this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const sourceBounds = !reduced && source?.classList.contains('item-sheet-workspace') ? source.getBoundingClientRect() : null;
    const copy = source ? this.snapshot(source, direction) : null;
    this.motion = copy ?? undefined;
    try {
      const target = await render();
      if (generation !== this.generation) return;
      if (direction === 'back') {
        this.returning = true;
        this.refreshUnderlay();
      }
      const moving = direction === 'back' ? copy?.sheet : target;
      if (!reduced && moving?.animate) {
        const rect = moving.getBoundingClientRect();
        const distance = (this.document.defaultView?.innerWidth ?? rect.right) - rect.left + 16;
        const otherWorkspace = direction === 'forward' ? sourceBounds
          : target?.classList.contains('item-sheet-workspace') ? target.getBoundingClientRect() : null;
        const scale = moving.classList.contains('item-sheet-reference-narrow') && rect.width && otherWorkspace?.width
          ? otherWorkspace.width / rect.width : 1;
        const frames = [
          { transform: `translateX(${distance}px)${scale === 1 ? '' : ` scaleX(${scale})`}` },
          { transform: 'translateX(0)' },
        ];
        await this.animate(moving, direction === 'forward' ? frames : frames.reverse());
      }
      if (generation !== this.generation) return;
      if (direction === 'back') this.underlays.pop()?.layer.remove();
      else if (source) {
        if (copy && target) {
          copy.layer.className = 'card-transition-layer card-transition-underlay';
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
  cancel(): void {
    this.generation++;
    for (const animation of this.animations) animation.cancel();
    this.animations.clear();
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
