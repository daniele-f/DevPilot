import { DOCUMENT } from '@angular/common';
import { ConnectedPosition, Overlay, OverlayModule } from '@angular/cdk/overlay';
import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import type { ContextStoryMatchLabel } from './context-story-suggestions';

@Component({
  selector: 'dp-context-story-match',
  imports: [OverlayModule],
  template: `
    <button #trigger cdkOverlayOrigin #origin="cdkOverlayOrigin" type="button" class="text-button match-label"
      [attr.aria-describedby]="reasonId()" [attr.aria-expanded]="open()"
      (pointerenter)="enter($event)" (pointerleave)="leave($event)"
      (focus)="trigger.matches(':focus-visible') && show()" (blur)="scheduleClose(trigger)"
      (click)="show()">{{ label() }}</button>
    <span [id]="reasonId()" role="tooltip" hidden>{{ reason() }}</span>
    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin"
      [cdkConnectedOverlayOpen]="open()" [cdkConnectedOverlayPositions]="positions"
      [cdkConnectedOverlayScrollStrategy]="scrollStrategy"
      [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="12"
      (overlayOutsideClick)="close()">
      <div class="match-tooltip" aria-hidden="true"
        (pointerenter)="enter($event)" (pointerleave)="leave($event, trigger)">{{ reason() }}</div>
    </ng-template>
  `,
  styles: `
    .match-label {
      padding: 4px 6px;
      color: var(--text);
      font-size: 12px;
      text-align: start;
      text-decoration: underline dotted;
      text-underline-offset: 3px;
      cursor: help;
    }
    .match-label:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .match-tooltip {
      box-sizing: border-box;
      max-width: min(17rem, calc(100vw - 24px));
      padding: 6px 10px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--raised);
      color: var(--text);
      box-shadow: var(--shadow);
      font-size: 12px;
      overflow-wrap: anywhere;
    }
  `,
})
export class ContextStoryMatch {
  readonly label = input.required<ContextStoryMatchLabel>();
  readonly reason = input.required<string>();
  readonly reasonId = input.required<string>();
  readonly open = signal(false);
  readonly scrollStrategy = inject(Overlay).scrollStrategies.reposition();
  readonly positions: ConnectedPosition[] = [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
  ];
  private readonly document = inject(DOCUMENT);
  private closeTimer?: ReturnType<typeof setTimeout>;
  private hovered = false;

  constructor() {
    // Dismiss the tooltip before Escape reaches the story panel.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !this.open()) return;
      event.preventDefault();
      event.stopPropagation();
      this.close();
    };
    this.document.addEventListener('keydown', onEscape, true);
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('keydown', onEscape, true);
      clearTimeout(this.closeTimer);
    });
  }

  show(): void {
    clearTimeout(this.closeTimer);
    this.open.set(true);
  }

  enter(event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    this.hovered = true;
    this.show();
  }

  leave(event: PointerEvent, trigger = event.currentTarget as HTMLButtonElement): void {
    if (event.pointerType === 'touch') return;
    this.hovered = false;
    this.scheduleClose(trigger);
  }

  scheduleClose(trigger: HTMLButtonElement): void {
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      if (!this.hovered && !trigger.matches(':focus-visible')) this.close();
    }, 150);
  }

  close(): void {
    clearTimeout(this.closeTimer);
    this.hovered = false;
    this.open.set(false);
  }
}
