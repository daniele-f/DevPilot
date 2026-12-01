import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, computed, inject, input, signal } from '@angular/core';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { activityChecklistItems, activityDetails } from '../core/activity';
import { Activity } from '../core/models';
import { AcceptanceSnapshot } from './acceptance-snapshot';
import { CardText } from './card-references';

@Component({
  selector: 'dp-activity-tooltip',
  imports: [OverlayModule, CardText, AcceptanceSnapshot],
  template: `
    @if (hasDetails()) {
    <button type="button" class="tooltip-trigger" cdkOverlayOrigin #origin="cdkOverlayOrigin"
      aria-label="Show activity details"
      [attr.aria-describedby]="open() ? tooltipId() : null"
      (mouseenter)="pointerEnter()" (mouseleave)="pointerLeave()"
      (focus)="show()" (blur)="scheduleClose()">
      ?
    </button>
    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin"
      [cdkConnectedOverlayOpen]="open()" [cdkConnectedOverlayPositions]="positions"
      [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="12"
      (detach)="close()">
      <div class="activity-tooltip" role="tooltip" [id]="tooltipId()"
        (focusin)="cancelClose()" (focusout)="scheduleClose()"
        (mouseenter)="pointerEnter()" (mouseleave)="pointerLeave()">
        <div class="tooltip-header">
          <div class="diff-summary"><dp-card-text [text]="details().summary" /></div>
          <button type="button" class="tooltip-close" aria-label="Close activity details"
            (click)="$event.stopPropagation(); dismiss(origin.elementRef.nativeElement)">×</button>
        </div>
        @if (checklist().length) {
          <div class="checklist-details">
            @for (criterion of checklist(); track $index) {
              <dp-acceptance-snapshot [criterion]="criterion" />
            }
          </div>
        } @else if (details().lines.length) {
          <div class="diff-lines">
            @for (line of details().lines; track $index) {
              <div class="diff-line" [class.diff-removed]="line.kind === 'removed'" [class.diff-added]="line.kind === 'added'">
                <span class="diff-marker" aria-hidden="true">{{ line.kind === 'removed' ? '−' : line.kind === 'added' ? '+' : ' ' }}</span>
                <span class="sr-only">{{ line.kind === 'removed' ? 'Removed: ' : line.kind === 'added' ? 'Added: ' : '' }}</span>
                <span class="diff-text">@if (line.parts; as parts) {
                  @for (part of parts; track $index) {@if (part.changed) {<mark><dp-card-text [literal]="true" [text]="part.text" /></mark>} @else {<dp-card-text [literal]="true" [text]="part.text" />}}
                } @else {<dp-card-text [literal]="true" [text]="line.text || ' '" />}</span>
              </div>
            }
          </div>
        }
      </div>
    </ng-template>
    }
  `,
  styles: [`
    :host { display: inline; }
    .tooltip-trigger {
      padding: 0; margin-inline-start: 4px; border: 0; background: transparent;
      color: var(--accent); font: inherit; font-weight: 600; cursor: help;
      text-decoration: none; text-underline-offset: 3px;
    }
    .tooltip-trigger:hover { text-decoration: underline dotted; }
    .tooltip-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 3px; }
    .activity-tooltip {
      box-sizing: border-box; width: min(480px, calc(100vw - 24px));
      max-height: min(420px, calc(100dvh - 24px));
      overflow: auto; overscroll-behavior: contain;
      border: 1px solid var(--border); border-radius: 10px;
      background: var(--raised); color: var(--text); box-shadow: var(--shadow);
      font-size: 12px; line-height: 1.6; overflow-wrap: anywhere;
      user-select: text;
    }
    .tooltip-header {
      display: flex; align-items: flex-start; gap: 8px; padding: 8px 8px 8px 14px;
      position: sticky; top: 0; z-index: 1; background: var(--raised);
      border-bottom: 1px solid var(--border);
    }
    .diff-summary { flex: 1; min-width: 0; padding-top: 4px; font-weight: 600; }
    .tooltip-close {
      display: grid; place-items: center; flex: 0 0 24px; width: 24px; height: 24px;
      padding: 0; border: 0; border-radius: 4px; background: transparent;
      color: var(--text); font: inherit; font-size: 18px; line-height: 1; cursor: pointer;
    }
    .tooltip-close:hover { background: var(--border); }
    .tooltip-close:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .checklist-details { display: grid; gap: 8px; padding: 8px; }
    .diff-lines { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; padding-bottom: 8px; }
    .diff-line { display: flex; padding: 2px 12px; min-height: 1.6em; }
    .diff-marker { flex: 0 0 20px; user-select: none; white-space: pre; }
    .diff-text { white-space: pre-wrap; min-width: 0; }
    .diff-removed { color: var(--error); background: color-mix(in srgb, var(--error) 12%, transparent); }
    .diff-added { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
    .diff-text mark { color: var(--text); font-weight: 700; border-radius: 2px; }
    .diff-removed mark { background: color-mix(in srgb, var(--error) 26%, var(--raised)); }
    .diff-added mark { background: color-mix(in srgb, var(--accent) 26%, var(--raised)); }
    .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  `],
})
export class ActivityTooltip {
  readonly activity = input.required<Activity>();
  readonly checklist = computed(() => activityChecklistItems(this.activity()));
  readonly hasDetails = computed(() => {
    const event = this.activity();
    if (event.kind === 'preview') return event.field === 'failed';
    if (event.kind === 'created') return false;
    if (event.kind === 'note_deleted' || event.kind === 'note_edited') return true;
    if (event.field === 'acceptance_criteria') return this.checklist().length > 0;
    return !['next_actor', 'status', 'archived_at', 'type'].includes(event.field ?? '');
  });
  readonly details = computed(() => activityDetails(this.activity()));
  readonly tooltipId = input.required<string>();
  readonly open = signal(false);
  readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -6 },
  ];
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly document = inject(DOCUMENT);
  private closeTimer?: ReturnType<typeof setTimeout>;
  private showTimer?: ReturnType<typeof setTimeout>;
  private hovered = false;

  constructor() {
    // Capture Escape before the story sheet handles it, including mouse-only hover.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (!this.open() && !this.showTimer)) return;
      event.preventDefault();
      event.stopPropagation();
      this.close();
    };
    this.document.addEventListener('keydown', escape, true);
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('keydown', escape, true);
      clearTimeout(this.closeTimer);
      clearTimeout(this.showTimer);
    });
  }

  show(): void {
    clearTimeout(this.closeTimer);
    clearTimeout(this.showTimer);
    this.showTimer = undefined;
    this.open.set(true);
  }

  pointerEnter(): void {
    this.hovered = true;
    clearTimeout(this.closeTimer);
    if (this.open() || this.showTimer) return;
    this.showTimer = setTimeout(() => this.show(), 350);
  }

  pointerLeave(): void {
    this.hovered = false;
    clearTimeout(this.showTimer);
    this.showTimer = undefined;
    this.scheduleClose();
  }

  scheduleClose(): void {
    clearTimeout(this.closeTimer);
    // Leave time to cross the gap and scroll or select the tooltip text.
    this.closeTimer = setTimeout(() => {
      const focused = this.document.activeElement;
      if (!this.hovered && !this.host.nativeElement.contains(focused) &&
          !this.document.getElementById(this.tooltipId())?.contains(focused)) this.close();
    }, 150);
  }

  cancelClose(): void {
    clearTimeout(this.closeTimer);
  }

  dismiss(trigger: HTMLElement): void {
    // Return keyboard focus before closing; the trigger's focus event may call show().
    if (this.document.getElementById(this.tooltipId())?.contains(this.document.activeElement)) {
      trigger.focus({ preventScroll: true });
    }
    this.hovered = false;
    this.close();
  }

  close(): void {
    clearTimeout(this.closeTimer);
    clearTimeout(this.showTimer);
    this.showTimer = undefined;
    this.open.set(false);
  }
}
