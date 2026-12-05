import { LoadingDots } from './loading-dots';
import { ErrorNotice } from './error-notice';
import { Component, DestroyRef, OnChanges, inject, input, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { message } from '../core/store';
import { SwitchControl } from './switch-control';

@Component({
  selector: 'dp-project-tool-permissions',
  imports: [LoadingDots, ErrorNotice, SwitchControl],
  template: `
    @if (client?.projectPermissions) {
      <div>
        <label dpSwitch [checked]="enabled()" [disabled]="!loaded() || saving()" descriptionId="project-tool-permissions-help"
          (checkedChange)="save($event)">Auto-approve tool permissions for all cards</label>
        <p id="project-tool-permissions-help">Automatically approves command and file-change permissions for every card in this project, including new cards. Card toggles stay on and locked until you turn this off. Individual card choices are preserved. Questions, proposals and merges still need your input.</p>
        @if (saving()) { <p role="status">Saving tool permissions<dp-loading-dots /></p> }
        @if (saved()) { <p role="status">Tool permissions saved.</p> }
        @if (error()) { <dp-error-notice context="Couldn’t load or save tool-permission settings." [error]="error()" /> }
      </div>
    }
  `,
  styles: [`:host { display: block; } p { margin-top: 12px; font-size: 12px; line-height: 1.5; }`],
})
export class ProjectToolPermissions implements OnChanges {
  readonly projectId = input.required<string>();
  readonly client = inject(CODEX_RUNS, { optional: true });
  readonly enabled = signal(false);
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly error = signal('');
  private version = 0;
  constructor() { inject(DestroyRef).onDestroy(() => this.version++); }
  ngOnChanges(): void {
    const version = ++this.version;
    this.loaded.set(false); this.enabled.set(false); this.saving.set(false); this.saved.set(false); this.error.set('');
    void this.load(version);
  }
  private async load(version: number): Promise<void> {
    if (!this.client?.projectPermissions) return;
    try {
      const state = await this.client.projectPermissions(this.projectId());
      if (version !== this.version) return;
      this.enabled.set(state.auto_approve); this.loaded.set(true);
    } catch (error) { if (version === this.version) this.error.set(message(error)); }
  }
  async save(enabled: boolean): Promise<void> {
    if (!this.client?.projectPermissions || !this.loaded() || this.saving()) return;
    const version = this.version;
    this.saving.set(true); this.saved.set(false); this.error.set('');
    try {
      const state = await this.client.projectPermissions(this.projectId(), enabled);
      if (version !== this.version) return;
      this.enabled.set(state.auto_approve); this.saved.set(true);
    } catch (error) { if (version === this.version) this.error.set(message(error)); }
    finally { if (version === this.version) this.saving.set(false); }
  }
}
