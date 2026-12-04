import { Component, ElementRef, input, model, viewChild } from '@angular/core';
import { Icon } from './icon';

@Component({
  selector: 'dp-context-story-search',
  imports: [Icon],
  template: `
    <label [attr.for]="inputId()">Find a story by title, description, or number</label>
    <div class="search-field">
      <dp-icon name="search" />
      <input #field [id]="inputId()" type="search" autocomplete="off"
        [value]="query()" (input)="query.set(field.value)" />
      @if (query()) {
        <button type="button" class="icon-button" aria-label="Clear search" title="Clear search"
          (click)="clearSearch()"><dp-icon name="close" /></button>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    label { display: block; margin: 12px 0 5px; }
    .search-field {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 4px 0 10px;
      color: var(--muted);
      background: var(--input);
      border: 1px solid var(--border);
      border-radius: 7px;
    }
    .search-field:focus-within { border-color: var(--accent); }
    .search-field:has(> input:focus-visible) {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .search-field > dp-icon { width: 16px; height: 16px; }
    input {
      flex: 1;
      min-width: 0;
      padding: 8px 0;
      background: transparent;
      border: 0;
    }
    input:focus-visible { outline: none; }
    input::-webkit-search-cancel-button { appearance: none; }
    .icon-button:focus-visible { outline-offset: -2px; }
  `],
})
export class ContextStorySearch {
  readonly inputId = input.required<string>();
  readonly query = model('');
  readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  clearSearch(): void {
    this.query.set('');
    this.field().nativeElement.focus({ preventScroll: true });
  }
}
