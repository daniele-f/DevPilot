import { Component, input } from '@angular/core';
import type { AcceptanceCriterion } from '../core/models';
import { NoteContent } from './note-content';

@Component({
  selector: 'dp-acceptance-snapshot',
  imports: [NoteContent],
  template: `
    <div class="acceptance-row">
      <input type="checkbox" inert [checked]="criterion().completed"
        [class.checked-by-codex]="criterion().completed && criterion().checked_by === 'codex'" />
      <div class="criterion-editor">
        <span class="sr-only">{{ status() }}.</span>
        <dp-note-content [body]="criterion().text" />
      </div>
    </div>
  `,
  styles: `
    :host { display: block; font-size: 14px; }
    .acceptance-row { margin-bottom: 0; }
  `,
})
export class AcceptanceSnapshot {
  readonly criterion = input.required<AcceptanceCriterion>();

  status(): string {
    const { completed, checked_by } = this.criterion();
    if (!completed) return 'Unchecked';
    if (checked_by === 'codex') return 'Checked by Codex';
    if (checked_by === 'user') return 'Checked by me';
    return 'Checked';
  }
}
