import { TitleCasePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import type { ItemType, Priority } from '../core/models';

const TYPE_SYMBOLS: Record<ItemType, string> = { bug: '⊗', idea: '✧', feature: '◇', task: '□' };

@Component({
  selector: 'span[dpStoryTypeSymbol]',
  host: { 'aria-hidden': 'true', '[attr.data-type]': 'type()' },
  template: '{{ symbols[type()] }}',
})
export class StoryTypeSymbol {
  readonly type = input.required<ItemType>();
  readonly symbols = TYPE_SYMBOLS;
}

@Component({
  selector: 'span[dpStoryTypeLabel]',
  imports: [StoryTypeSymbol],
  host: { class: 'type-label', '[attr.data-type]': 'type()' },
  template: `<span dpStoryTypeSymbol [type]="type()"></span>{{ type() }}`,
})
export class StoryTypeLabel {
  readonly type = input.required<ItemType>();
}

@Component({
  selector: 'span[dpStoryPriority]',
  imports: [TitleCasePipe],
  host: { class: 'priority', '[attr.data-priority]': 'priority()' },
  template: `
    @if (showBars()) {
      <span class="priority-bars" aria-hidden="true"><i></i><i></i><i></i></span>
    }
    {{ priority() | titlecase }}
  `,
})
export class StoryPriority {
  readonly priority = input.required<Priority>();
  readonly showBars = input(true);
}
