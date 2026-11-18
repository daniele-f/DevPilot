import { Component, DestroyRef, OnChanges, inject, input, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { message } from '../core/store';
import { ErrorNotice } from './error-notice';

@Component({
  selector: 'dp-project-text-settings',
  imports: [ErrorNotice],
  template: `
    @if (client?.textSettings) {
      <fieldset>
        <legend>Text editing</legend>
        <div class="text-setting-row">
          <input id="automatic-rewriting" type="checkbox" [checked]="enabled()" [disabled]="!loaded() || saving()"
            (change)="save($event)" aria-describedby="automatic-rewriting-help" />
          <div class="text-setting-copy">
            <label for="automatic-rewriting">Automatically rewrite card text with Codex</label>
            <p id="automatic-rewriting-help">When enabled, Codex automatically improves card titles and descriptions and updates story types during runs for all cards in this project. You can still use the AI buttons to rewrite fields manually.</p>
          </div>
        </div>
        @if (saving()) { <p role="status">Saving text editing settings...</p> }
        @if (saved()) { <p role="status">Text editing settings saved.</p> }
        @if (error()) { <dp-error-notice context="Couldn’t load or save text editing settings." [error]="error()" /> }
      </fieldset>
    }
  `,
  styles: [`
    :host { display: block; }
    fieldset { min-width: 0; border: 0; padding: 0; margin: 0; }
    legend { margin-bottom: 12px; font-weight: 500; }
    .text-setting-row { display: flex; flex-direction: row; align-items: flex-start; gap: 8px; }
    .text-setting-copy { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    label { display: block; margin: 0; cursor: pointer; }
    input { flex: 0 0 auto; width: 16px; height: 16px; margin-top: 3px; accent-color: var(--accent); }
    p { margin: 12px 0 0; font-size: 12px; line-height: 1.5; }
  `],
})
export class ProjectTextSettings implements OnChanges {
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
    if (!this.client?.textSettings) return;
    try {
      const state = await this.client.textSettings(this.projectId());
      if (version !== this.version) return;
      this.enabled.set(state.automatic_rewriting); this.loaded.set(true);
    } catch (error) { if (version === this.version) this.error.set(message(error)); }
  }

  async save(event: Event): Promise<void> {
    const control = event.target as HTMLInputElement;
    const enabled = control.checked;
    control.checked = this.enabled();
    if (!this.client?.textSettings || !this.loaded() || this.saving()) return;
    const version = this.version;
    this.saving.set(true); this.saved.set(false); this.error.set('');
    try {
      const state = await this.client.textSettings(this.projectId(), enabled);
      if (version !== this.version) return;
      this.enabled.set(state.automatic_rewriting); this.saved.set(true);
    } catch (error) { if (version === this.version) this.error.set(message(error)); }
    finally { if (version === this.version) this.saving.set(false); }
  }
}
