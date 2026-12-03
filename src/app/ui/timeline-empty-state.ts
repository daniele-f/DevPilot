import { Component, input } from '@angular/core';

@Component({
  selector: 'p[dpTimelineEmptyState]',
  host: { class: 'muted', role: 'status', '[class.timeline-empty-visible]': 'visible()' },
  template: "{{ visible() ? 'No entries match the current filters. Use Filter to show notes or activities.' : '' }}",
  styles: [`
    :host { font-size: 14px; line-height: 1.7; }
    :host(:not(.timeline-empty-visible)) { margin: 0; }
  `],
})
export class TimelineEmptyState {
  readonly visible = input.required<boolean>({ alias: 'dpTimelineEmptyState' });
}
