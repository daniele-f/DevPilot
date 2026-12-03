import { Component, input, output } from '@angular/core';
import { Icon } from './icon';

type ScrollEdge = 'top' | 'bottom';

@Component({
  selector: 'dp-card-scroll-controls',
  imports: [Icon],
  host: {
    class: 'card-scroll-controls',
    role: 'group',
    'aria-label': 'Scroll controls',
  },
  template: `
    <button type="button" class="icon-button card-scroll-arrow" aria-label="Scroll to top"
      title="Scroll to top and keep following" [class.active]="following() === 'top'"
      [attr.aria-pressed]="following() === 'top'" (click)="follow.emit('top')">
      <dp-icon name="arrow-up" />
    </button>
    <button type="button" class="icon-button card-scroll-arrow" aria-label="Scroll to bottom"
      title="Scroll to bottom and keep following" [class.active]="following() === 'bottom'"
      [attr.aria-pressed]="following() === 'bottom'" (click)="follow.emit('bottom')">
      <dp-icon name="arrow-down" />
    </button>
  `,
})
export class CardScrollControls {
  readonly following = input<ScrollEdge | null>(null);
  readonly follow = output<ScrollEdge>();
}
