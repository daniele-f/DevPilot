import { afterEveryRender, DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import { Item } from '../core/models';
import { collapsedLaneLandingTransform } from './board-card-landing';

type BoardMoveAnchor = Pick<DOMRect, 'left' | 'top' | 'width'> & { collapsed: boolean };
type Point = Pick<DOMRect, 'left' | 'top'>;
type Size = Pick<DOMRect, 'width' | 'height'>;
const landingEase = 'cubic-bezier(.2, .8, .25, 1)';

export function collapsedLaneStagingPoint(
  source: Pick<Point, 'left'>, target: Point & Size, card: Size, viewport: Size,
): Point {
  const gap = 12;
  const margin = 8;
  const left = target.left - gap - card.width;
  const right = target.left + target.width + gap;
  const maxLeft = viewport.width - card.width - margin;
  const maxTop = viewport.height - card.height - margin;
  const clamp = (value: number, max: number) => Math.max(margin, Math.min(value, max));
  const sides = source.left <= target.left ? [left, right] : [right, left];
  const beside = sides.find(x => x >= margin && x <= maxLeft);
  if (beside !== undefined) return { left: beside, top: clamp(target.top, maxTop) };

  const below = target.top + target.height + gap;
  const above = target.top - card.height - gap;
  return {
    left: clamp(target.left + (target.width - card.width) / 2, maxLeft),
    top: clamp(below > maxTop && above >= margin ? above : below, maxTop),
  };
}

export function boardStatusMoveFrames(
  source: BoardMoveAnchor, target: BoardMoveAnchor, card: Size, stage?: Point,
): Keyframe[] {
  if (stage) {
    const transform = `translate3d(${stage.left}px, ${stage.top}px, 0)`;
    return [{ transform }, { transform, offset: .36, easing: landingEase }, { transform: collapsedLaneLandingTransform(target, card) }];
  }
  return [source, target].map(anchor => ({
    transform: anchor.collapsed ? collapsedLaneLandingTransform(anchor, card) : `translate3d(${anchor.left}px, ${anchor.top}px, 0)`,
  }));
}

/** Watches the persisted status of the open story and animates its real board destination. */
@Directive({ selector: '[dpBoardStatusMotion]' })
export class BoardStatusMotion {
  readonly story = input<Item | null>(null, { alias: 'dpBoardStatusMotion' });
  private readonly board = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private previous: { item: Item; anchor: BoardMoveAnchor | null; board: DOMRect; scrollLeft: number } | null = null;
  private cancel?: () => void;

  constructor() {
    afterEveryRender(() => this.rendered());
    inject(DestroyRef).onDestroy(() => this.cancel?.());
  }

  private rendered(): void {
    const item = this.story();
    const previous = this.previous;
    if (!item || item.id !== previous?.item.id || item.project_id !== previous.item.project_id) this.cancel?.();
    if (!item || this.board.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.previous = null;
      this.cancel?.();
      return;
    }
    const destination = this.locate(item);
    if (previous?.anchor && destination && item.id === previous.item.id &&
        item.project_id === previous.item.project_id && item.status !== previous.item.status) {
      this.cancel?.();
      this.play(destination, previous);
    }
    const rect = destination?.element.getBoundingClientRect();
    this.previous = { item, anchor: destination && rect ? { left: rect.left, top: rect.top, width: rect.width, collapsed: destination.collapsed } : null,
      board: this.board.getBoundingClientRect(), scrollLeft: this.board.scrollLeft };
  }

  private locate(item: Item): { element: HTMLElement; collapsed: boolean } | null {
    const lane = this.board.querySelector<HTMLElement>(`:scope > [data-lane-status="${item.status}"]`);
    if (!lane) return null;
    const collapsed = lane.classList.contains('lane-collapsed');
    const element = collapsed ? lane.querySelector<HTMLElement>(':scope > header') :
      Array.from(lane.querySelectorAll<HTMLElement>('[data-board-card-id]')).find(card => card.dataset['boardCardId'] === item.id);
    return element ? { element, collapsed } : null;
  }

  private play(destination: { element: HTMLElement; collapsed: boolean }, previous: NonNullable<BoardStatusMotion['previous']>): void {
    const { element, collapsed } = destination;
    const document = this.board.ownerDocument;
    const window = document.defaultView;
    const sheet = this.board.closest('app-root')?.querySelector<HTMLElement>('dp-item-panel > .item-sheet');
    const backdrop = sheet?.parentElement?.querySelector<HTMLElement>(':scope > .sheet-backdrop');
    const template = collapsed ? this.board.querySelector<HTMLElement>(':scope > .board-status-motion-template') : element;
    if (!sheet?.animate || !template || !window || !previous.anchor) return;

    element.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    const target = element.getBoundingClientRect();
    if (!target.width || !target.height) return;
    const board = this.board.getBoundingClientRect();
    const source = {
      ...previous.anchor,
      left: Math.max(-32, Math.min(window.innerWidth, previous.anchor.left + board.left - previous.board.left + previous.scrollLeft - this.board.scrollLeft)),
      top: Math.max(-32, Math.min(window.innerHeight, previous.anchor.top + board.top - previous.board.top)),
    };

    const preview = template.cloneNode(true) as HTMLElement;
    preview.className = 'item-card board-status-motion-preview';
    preview.removeAttribute('hidden');
    preview.removeAttribute('id');
    preview.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    preview.inert = true;
    preview.setAttribute('aria-hidden', 'true');
    preview.style.width = `${collapsed ? (previous.anchor.width > 100 ? previous.anchor.width : 224) : target.width}px`;
    document.body.append(preview);
    const bounds = preview.getBoundingClientRect();
    const stage = source.collapsed && collapsed ? collapsedLaneStagingPoint(source, target, bounds, {
      width: window.innerWidth, height: window.innerHeight,
    }) : undefined;
    const start = stage ?? source;
    const sheetBounds = sheet.getBoundingClientRect();
    const overlapsSheet = Math.max(start.left + bounds.width, target.right) > sheetBounds.left &&
      Math.min(start.left, target.left) < sheetBounds.right &&
      Math.max(start.top + bounds.height, target.bottom) > sheetBounds.top && Math.min(start.top, target.top) < sheetBounds.bottom;
    const delay = 105;
    const duration = stage ? 350 : 230;
    const peekDuration = duration + 310;
    const timing = { duration: peekDuration, fill: 'both' } as const;
    const peek = [{ opacity: 1 }, { opacity: .14, offset: delay / peekDuration },
      { opacity: .14, offset: (delay + duration + 43) / peekDuration }, { opacity: 1 }];
    const targetAnchor = { left: target.left, top: target.top, width: target.width, collapsed };
    const animations = [preview.animate(boardStatusMoveFrames(source, targetAnchor, bounds, stage), {
      duration, delay, easing: stage ? 'linear' : landingEase, fill: 'both',
    })];
    if (backdrop) animations.push(backdrop.animate(peek, timing));
    if (overlapsSheet) animations.push(sheet.animate(peek, timing));
    const hiddenTarget = collapsed ? null : element.animate([{ opacity: 0 }, { opacity: 0 }], { duration: delay + duration, fill: 'both' });
    const cleanup = () => {
      if (this.cancel === cleanup) this.cancel = undefined;
      preview.remove();
      hiddenTarget?.cancel();
      for (const animation of animations) animation.cancel();
    };
    this.cancel = cleanup;
    void animations[0].finished.then(() => {
      preview.remove();
      hiddenTarget?.cancel();
    }, () => {});
    void Promise.allSettled(animations.map(animation => animation.finished)).then(cleanup);
  }
}
