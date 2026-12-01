import { Directive, inject, input } from '@angular/core';
import { SettingsPreferences } from '../core/settings-preferences';

@Directive({
  selector: 'details[dpStoryDisclosure]',
  host: {
    '[open]': 'preferences.storySectionExpanded(section())',
    '(toggle)': 'remember($event)',
  },
})
export class StoryDisclosure {
  readonly section = input.required<string>({ alias: 'dpStoryDisclosure' });
  protected readonly preferences = inject(SettingsPreferences);

  protected remember(event: Event): void {
    this.preferences.setStorySectionExpanded(this.section(), (event.target as HTMLDetailsElement).open);
  }
}
