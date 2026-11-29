import { Component, input } from '@angular/core';
import { Icon } from './icon';

@Component({
  selector: 'button[dpIconToggle]',
  imports: [Icon],
  host: {
    class: 'secondary toggle-button',
    type: 'button',
    '[attr.aria-label]': 'label()',
    '[attr.aria-pressed]': 'pressed()',
  },
  template: `<dp-icon [name]="pressed() ? 'check' : 'close'" />`,
  styles: [`:host { min-inline-size: 2.5rem; padding-inline: 0.5rem; }`],
})
export class IconToggle {
  readonly label = input.required<string>();
  readonly pressed = input.required<boolean>();
}
