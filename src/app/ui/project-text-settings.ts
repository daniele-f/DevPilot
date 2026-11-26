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
        <div class="sub-options">
          <label><input type="checkbox" [checked]="approval()" [disabled]="!loaded() || saving() || !enabled()"
            (change)="save($event, 'require_approval')" aria-describedby="rewrite-approval-help" /> Apply changes only after approval</label>
          <p id="rewrite-approval-help">Review the before/after comparison on each card, then approve or reject the proposal. Manual AI buttons are unaffected.</p>
        </div>
        <div class="text-setting-row">
          <input id="restrict-title-rewrites" type="checkbox" [checked]="restrictTitles()" [disabled]="!loaded() || saving()"
            (change)="save($event, 'restrict_title_rewrites')" aria-describedby="restrict-title-rewrites-help" />
          <div class="text-setting-copy">
            <label for="restrict-title-rewrites">Protect existing card titles from AI edits</label>
            <p id="restrict-title-rewrites-help">AI can suggest a title when you create a card or use Rewrite with AI. Codex keeps the saved title during runs and connected tool edits.</p>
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
    .sub-options { margin-inline-start: 24px; margin-block-start: 12px; }
    .sub-options label { display: flex; flex-direction: row; justify-content: flex-start; align-items: center; gap: 8px; min-height: 44px; }
    .sub-options label:has(input:disabled) { opacity: 0.6; cursor: default; }
    .sub-options input { margin: 0; }
    .sub-options p { margin: 0 0 12px 24px; }
  `],
})
export class ProjectTextSettings implements OnChanges {
  readonly projectId = input.required<string>();
  readonly client = inject(CODEX_RUNS, { optional: true });
  readonly enabled = signal(false);
  readonly restrictTitles = signal(false);
  readonly approval = signal(false);
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly error = signal('');
  private version = 0;

  constructor() { inject(DestroyRef).onDestroy(() => this.version++); }

  ngOnChanges(): void {
    const version = ++this.version;
    this.loaded.set(false); this.enabled.set(false); this.restrictTitles.set(false); this.approval.set(false); this.saving.set(false); this.saved.set(false); this.error.set('');
    void this.load(version);
  }

  private async load(version: number): Promise<void> {
    if (!this.client?.textSettings) return;
    try {
      const state = await this.client.textSettings(this.projectId());
      if (version !== this.version) return;
      this.enabled.set(state.automatic_rewriting); this.loaded.set(true);
      this.restrictTitles.set(state.restrict_title_rewrites ?? false); this.approval.set(state.require_approval ?? false);
    } catch (error) { if (version === this.version) this.error.set(message(error)); }
  }

  async save(event: Event, key: 'automatic_rewriting' | 'restrict_title_rewrites' | 'require_approval' = 'automatic_rewriting'): Promise<void> {
    const control = event.target as HTMLInputElement;
    const enabled = control.checked;
    const settings = { automatic_rewriting: this.enabled(), restrict_title_rewrites: this.restrictTitles(), require_approval: this.approval() };
    control.checked = settings[key];
    settings[key] = enabled;
    if (!this.client?.textSettings || !this.loaded() || this.saving()) return;
    if (key === 'require_approval' && !this.enabled()) return;
    const version = this.version;
    this.saving.set(true); this.saved.set(false); this.error.set('');
    try {
      const state = await this.client.textSettings(this.projectId(), settings.automatic_rewriting, settings);
      if (version !== this.version) return;
      this.enabled.set(state.automatic_rewriting); this.saved.set(true);
      this.restrictTitles.set(state.restrict_title_rewrites ?? false); this.approval.set(state.require_approval ?? false);
    } catch (error) { if (version === this.version) this.error.set(message(error)); }
    finally { if (version === this.version) this.saving.set(false); }
  }
}
