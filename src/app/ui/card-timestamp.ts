import { DatePipe } from '@angular/common';
import { Component, inject, input } from '@angular/core';
import { SettingsPreferences } from '../core/settings-preferences';

@Component({
  selector: 'dp-card-timestamp',
  imports: [DatePipe],
  host: { style: 'display: contents' },
  template: `
    @let value = timestamp();
    @let formats = timestampFormats(value);
    <time [attr.datetime]="value" [attr.title]="value | date:formats.dateTimeZone">{{ value | date:formats.compactDateTime }}</time>
  `,
})
export class CardTimestamp {
  readonly timestamp = input.required<string>();
  protected readonly timestampFormats = inject(SettingsPreferences).timestampFormats;
}
