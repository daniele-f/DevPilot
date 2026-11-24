import { Component, ElementRef, input, model, viewChild } from '@angular/core';

@Component({
  selector: 'dp-context-story-search',
  template: `
    <label [attr.for]="inputId()">Find a story by title or number</label>
    <input #field [id]="inputId()" type="search" autocomplete="off"
      [value]="query()" (input)="query.set(field.value)" />
  `,
  styles: [`
    :host { display: block; }
    label { display: block; margin: 12px 0 5px; }
  `],
})
export class ContextStorySearch {
  readonly inputId = input.required<string>();
  readonly query = model('');
  readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
}
