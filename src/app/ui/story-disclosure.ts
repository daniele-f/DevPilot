import { Directive, inject, input, linkedSignal } from '@angular/core';
import { SettingsPreferences } from '../core/settings-preferences';

@Directive({
  selector: 'details[dpStoryDisclosure]',
  host: {
    '[open]': 'autoExpanded() ?? preferences.storySectionExpanded(section())',
    '(toggle)': 'remember($event)',
  },
})
export class StoryDisclosure {
  readonly section = input.required<string>({ alias: 'dpStoryDisclosure' });
  readonly expandForNextAction = input(false);
  protected readonly preferences = inject(SettingsPreferences);
  protected readonly autoExpanded = linkedSignal<boolean | null>(() => this.expandForNextAction() ? true : null);

  protected remember(event: Event): void {
    const open = (event.target as HTMLDetailsElement).open;
    if (this.expandForNextAction()) this.autoExpanded.set(open);
    else this.preferences.setStorySectionExpanded(this.section(), open);
  }
}
