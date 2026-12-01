import { Component, ElementRef, input, output, viewChild } from '@angular/core';

@Component({
  selector: 'dp-context-story-mode-picker',
  template: `
    <div class="picker-modes" role="group" aria-label="Find context stories">
      <button #search type="button" [attr.aria-controls]="searchControls()"
        [attr.aria-expanded]="searchOpen()" (click)="searchOpenChange.emit(!searchOpen())">Search story</button>
    </div>
    @if (searchOpen()) {
      <button type="button" class="secondary" aria-label="Done finding context stories"
        (click)="close(search)">Done</button>
    }
  `,
  styles: [`
    :host { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .picker-modes {
      display: inline-flex;
      min-inline-size: 0;
      gap: 2px;
      padding: 3px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--raised);
    }
    button {
      min-block-size: 32px;
      padding: 4px 10px;
      font-size: 13px;
      white-space: normal;
    }
    .picker-modes button {
      border: 1px solid transparent;
      border-radius: 0;
    }
    .picker-modes button:first-child {
      border-start-start-radius: 6px;
      border-end-start-radius: 6px;
    }
    .picker-modes button:last-child {
      border-start-end-radius: 6px;
      border-end-end-radius: 6px;
    }
    .picker-modes button:hover { background: var(--hover); }
    .picker-modes button[aria-expanded="true"] {
      border-color: var(--accent);
      background: var(--accent);
      color: var(--accent-ink);
    }
    .picker-modes button:focus-visible { outline-offset: -3px; outline-color: currentColor; }
    @media (pointer: coarse) {
      button { min-block-size: 44px; }
    }
  `],
})
export class ContextStoryModePicker {
  readonly searchOpen = input.required<boolean>();
  readonly searchControls = input<string>();
  readonly searchOpenChange = output<boolean>();
  readonly searchButton = viewChild.required<ElementRef<HTMLButtonElement>>('search');

  close(button: HTMLButtonElement): void {
    this.searchOpenChange.emit(false);
    button.focus({ preventScroll: true });
  }
}
