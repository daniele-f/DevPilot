import { Component, booleanAttribute, computed, input } from '@angular/core';
import { Icon } from './icon';

@Component({
  selector: 'button[dpCollapseToggle]',
  imports: [Icon],
  host: {
    class: 'icon-button',
    type: 'button',
    '[class.lane-toggle]': 'lane()',
    '[attr.aria-expanded]': 'expanded() || forceExpanded()',
    '[attr.aria-controls]': 'controls()',
    '[attr.aria-label]': "action() + ' ' + target()",
    '[attr.aria-description]': 'exactCount()',
    '[title]': "exactCount() || action() + ' ' + (titleTarget() || target())",
  },
  template: `<dp-icon [name]="lane() || expanded() ? 'lane-collapse' : 'lane-expand'" />`,
})
export class CollapseToggle {
  readonly expanded = input.required<boolean>();
  readonly lane = input(false, { transform: booleanAttribute });
  readonly laneCount = input(0);
  readonly forceExpanded = input(false);
  readonly controls = input.required<string>();
  readonly target = input.required<string>();
  readonly titleTarget = input('');
  readonly action = computed(() => this.expanded() ? 'Collapse' : 'Expand');

  protected readonly exactCount = computed(() =>
    this.lane() && !this.expanded() && this.laneCount() > 99 ? `${this.laneCount()} stories` : null,
  );
}
