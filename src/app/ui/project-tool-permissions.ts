import { Component, DestroyRef, OnChanges, inject, input, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { message } from '../core/store';

@Component({
  selector: 'dp-project-tool-permissions',
  template: `
    @if (client?.projectPermissions) {
      <section aria-labelledby="project-tool-permissions-heading">
        <h3 id="project-tool-permissions-heading">Tool permissions</h3>
        <label><input type="checkbox" [checked]="enabled()" [disabled]="!loaded() || saving()"
          (change)="save($event)" aria-describedby="project-tool-permissions-help" /> Auto-approve tool permissions for all cards</label>
        <p id="project-tool-permissions-help">Automatically approves command and file-change permissions for every card in this project, including new cards. Card toggles stay on and locked until you turn this off. Individual card choices are preserved. Questions, proposals and merges still need your input.</p>
        @if (saving()) { <p role="status">Saving tool permissions…</p> }
        @if (saved()) { <p role="status">Tool permissions saved.</p> }
        @if (error()) { <p class="error" role="alert">{{error()}}</p> }
      </section>
    }
  `,
  styles: [`:host { display: block; } section { border-top: 1px solid var(--border); margin-top: 20px; padding-top: 16px; } h3 { margin: 0 0 12px; } label { display: flex; flex-direction: row; align-items: flex-start; gap: 8px; } input { flex: 0 0 auto; width: 16px; height: 16px; padding: 0; margin-top: 3px; accent-color: var(--accent); } p { font-size: 12px; line-height: 1.5; }`],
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
  async save(event: Event): Promise<void> {
    const control = event.target as HTMLInputElement;
    const enabled = control.checked;
    control.checked = this.enabled();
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
