import { Component, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { TimelinePreferences } from '../core/timeline-preferences';
import { Icon } from './icon';

@Component({
  selector: 'dp-timeline-filter',
  imports: [Icon],
  host: {
    '(click)': 'interacted.emit()',
    '(document:click)': 'closeOutside($event)',
    '(keydown.escape)': 'closeOnEscape($event)',
    '(focusout)': 'closeOnFocusOut($event)',
  },
  template: `
    <button #trigger type="button" class="secondary" (click)="open.set(!open())"
      [attr.aria-expanded]="open()" aria-label="Filter notes and activities">
      <dp-icon name="filter" /> Filter
    </button>
    @if (open()) {
      <div class="timeline-filter-panel" role="group" aria-label="Show timeline entries">
        <label><input type="checkbox" [checked]="preferences.showNotes()"
          (change)="preferences.setShowNotes($any($event.target).checked)" /> Notes</label>
        <label><input type="checkbox" [checked]="preferences.showActivities()"
          (change)="preferences.setShowActivities($any($event.target).checked)" /> Activities</label>
      </div>
    }
  `,
  styles: [`
    :host { position: relative; display: inline-block; }
    .timeline-filter-panel {
      position: absolute; right: 0; top: calc(100% + 6px); z-index: 20;
      min-width: 160px; padding: 12px; display: grid; gap: 12px;
      border: 1px solid var(--border); border-radius: 10px;
      background: var(--panel); box-shadow: var(--shadow-compact);
    }
    label { display: flex; flex-direction: row; align-items: center; gap: 8px; cursor: pointer; }
    input { width: 16px; height: 16px; margin: 0; padding: 0; accent-color: var(--accent); }
  `],
})
export class TimelineFilter {
  readonly interacted = output<void>();
  readonly preferences = inject(TimelinePreferences);
  readonly open = signal(false);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  closeOutside(event: Event): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }

  closeOnFocusOut(event: FocusEvent): void {
    // Clicking label text can briefly move focus to the document before the
    // label's default action focuses and toggles its checkbox. Keep it mounted
    // for that action; the document click handler handles clicks outside.
    if (event.relatedTarget && !this.host.nativeElement.contains(event.relatedTarget as Node)) this.open.set(false);
  }

  closeOnEscape(event: Event): void {
    if (!this.open()) return;
    event.stopPropagation();
    this.open.set(false);
    this.trigger()?.nativeElement.focus();
  }
}
