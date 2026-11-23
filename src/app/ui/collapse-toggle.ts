import { Component, computed, input } from '@angular/core';
import { Icon } from './icon';

@Component({
  selector: 'button[dpCollapseToggle]',
  imports: [Icon],
  host: {
    class: 'icon-button',
    type: 'button',
    '[attr.aria-expanded]': 'expanded() || forceExpanded()',
    '[attr.aria-controls]': 'controls()',
    '[attr.aria-label]': "action() + ' ' + target()",
    '[title]': "action() + ' ' + (titleTarget() || target())",
  },
  template: `<dp-icon [name]="expanded() ? 'lane-collapse' : 'lane-expand'" />`,
})
export class CollapseToggle {
  readonly expanded = input.required<boolean>();
  readonly forceExpanded = input(false);
  readonly controls = input.required<string>();
  readonly target = input.required<string>();
  readonly titleTarget = input('');
  readonly action = computed(() => this.expanded() ? 'Collapse' : 'Expand');
}
