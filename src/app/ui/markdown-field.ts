import { Component, contentChild, input, signal } from '@angular/core';
import { Icon } from './icon';
import { MARKDOWN_RICH_MODE } from './markdown-mode';
import { RichMarkdownEditor } from './rich-markdown-editor';

/** Keep the Markdown form value behind a single formatted writing view. */
@Component({
  selector: 'dp-markdown-field',
  host: { role: 'group', '[attr.aria-label]': 'label()' },
  providers: [{ provide: MARKDOWN_RICH_MODE, useFactory: () => signal(true).asReadonly() }],
  imports: [Icon],
  template: `
    <ng-content />
    @if (editor(); as field) {
      @if (field.collapsible()) {
        <button type="button" class="description-toggle" (click)="field.toggleExpanded()"
          [attr.aria-controls]="field.editorId" [attr.aria-expanded]="field.expanded()"
          [attr.aria-label]="field.expanded() ? 'Collapse description' : 'Expand description'">
          <dp-icon [name]="field.expanded() ? 'chevron-up' : 'chevron-down'" />
        </button>
      }
    }
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; }
  `,
})
export class MarkdownField {
  readonly label = input.required<string>();
  protected readonly editor = contentChild(RichMarkdownEditor);
}
