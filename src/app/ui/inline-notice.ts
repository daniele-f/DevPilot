import { Component, input } from '@angular/core';
import { Icon } from './icon';

@Component({
  selector: 'dp-inline-notice',
  imports: [Icon],
  host: {
    '[attr.data-type]': 'type()',
    '[attr.role]': "type() === 'error' ? 'alert' : type() === 'warning' ? 'status' : 'note'",
  },
  template: `
    <dp-icon [name]="type()" />
    <div><span class="sr-only">{{ labels[type()] }}. </span><ng-content /></div>
  `,
  styles: [`
    :host {
      --notice-color: var(--info);
      display: flex;
      align-items: flex-start;
      gap: 8px;
      min-width: 0;
      padding: 10px 12px;
      border: 1px solid color-mix(in srgb, var(--notice-color) 35%, transparent);
      border-radius: 8px;
      background: color-mix(in srgb, var(--notice-color) 7%, var(--panel));
      color: var(--text);
      font-size: 13px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }
    :host([data-type="warning"]) { --notice-color: var(--warning); }
    :host([data-type="error"]) { --notice-color: var(--error); }
    dp-icon { color: var(--notice-color); margin-top: 1px; }
    div { min-width: 0; flex: 1; }
  `],
})
export class InlineNotice {
  readonly type = input<'info' | 'warning' | 'error'>('info');
  readonly labels = { info: 'Information', warning: 'Warning', error: 'Error' };
}
