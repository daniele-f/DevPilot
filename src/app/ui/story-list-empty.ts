import { Component, input } from '@angular/core';
import { Icon } from './icon';

@Component({
  selector: 'div[dpStoryListEmpty]',
  imports: [Icon],
  host: { class: 'empty-list' },
  template: `
    <dp-icon [name]="icon()" />
    <ng-content select="h2, h3" />
    <p>{{ description() }}</p>
    <ng-content />
  `,
})
export class StoryListEmpty {
  readonly icon = input.required<string>();
  readonly description = input.required<string>();
}
