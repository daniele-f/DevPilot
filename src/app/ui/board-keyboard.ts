import { Directive, ElementRef, inject } from '@angular/core';

/** Arrow keys only apply to card openers and lane toggles; Tab stays native. */
@Directive({ selector: '[dpBoardKeyboard]', host: { '(keydown)': 'navigate($event)' } })
export class BoardKeyboard {
  private readonly root = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private preferredRow: number | null = null;
  private lastTarget: HTMLElement | null = null;

  navigate(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches('.card-open, .lane-toggle')) return;
    const lane = target.closest<HTMLElement>('.board-column');
    const lanes = Array.from(this.root.querySelectorAll<HTMLElement>('.board-column'));
    if (!lane) return;
    const cards = (column: HTMLElement) => Array.from(column.querySelectorAll<HTMLElement>(
      '.column-items:not([inert]) > .lane-cards:not(.lane-cards-leave) .card-open',
    ));
    const row = cards(lane).indexOf(target);
    if (target !== this.lastTarget) this.preferredRow = row >= 0 ? row : null;
    let next: HTMLElement | undefined;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const adjacent = lanes[lanes.indexOf(lane) + (event.key === 'ArrowRight' ? 1 : -1)];
      if (adjacent) {
        const available = cards(adjacent);
        next = available[Math.min(this.preferredRow ?? 0, available.length - 1)]
          ?? adjacent.querySelector<HTMLElement>('.lane-toggle') ?? undefined;
      }
    } else if (event.key === 'ArrowUp') {
      if (row >= 0) {
        next = row === 0 ? lane.querySelector<HTMLElement>('.lane-toggle') ?? undefined
          : cards(lane)[row - 1];
        this.preferredRow = row === 0 ? null : row - 1;
      }
    } else {
      const available = cards(lane);
      next = available[row + 1];
      if (next) this.preferredRow = available.indexOf(next);
    }
    event.preventDefault();
    if (next) {
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      this.lastTarget = next;
    }
  }
}
