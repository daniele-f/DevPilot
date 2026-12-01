import { Component, computed, input } from '@angular/core';
import { CodexRun } from '../core/codex-runs';

@Component({
  selector: 'dp-codex-status-pill',
  template: `
    <span class="codex-work-indicator" role="status" [class.codex-work-waiting]="status() === 'waiting' || status() === 'needs_input'">
      @if (status() === 'starting' || status() === 'running') { <span class="codex-work-spinner" aria-hidden="true"></span> }
      <span>{{label()}}@if (status() === 'starting') { <span class="loading-dots" aria-hidden="true">…</span> }</span>
    </span>
  `,
})
export class CodexStatusPill {
  readonly status = input.required<CodexRun['status']>();
  readonly approval = input(false);
  readonly label = computed(() => this.status() === 'waiting' && this.approval() ? 'Need approval' : ({ starting: 'Codex starting', running: 'Codex working', waiting: 'Waiting for you',
    review: 'Ready for Review', needs_input: 'Waiting for you', failed: 'Codex failed', interrupted: 'Codex stopped' })[this.status()]);
}
