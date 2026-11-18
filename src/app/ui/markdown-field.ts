import { Component, input, signal } from '@angular/core';
import { MARKDOWN_RICH_MODE } from './markdown-mode';

/** Keep the Markdown form value behind a single formatted writing view. */
@Component({
  selector: 'dp-markdown-field',
  host: { role: 'group', '[attr.aria-label]': 'label()' },
  providers: [{ provide: MARKDOWN_RICH_MODE, useFactory: () => signal(true).asReadonly() }],
  template: `<ng-content />`,
  styles: `
    :host { display: block; width: 100%; min-width: 0; }
  `,
})
export class MarkdownField {
  readonly label = input.required<string>();
}
