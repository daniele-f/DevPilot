import { Component, DestroyRef, OnChanges, inject, input, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { message } from '../core/store';
import { ErrorNotice } from './error-notice';
import { SwitchControl } from './switch-control';

@Component({
  selector: 'dp-project-text-settings',
  imports: [ErrorNotice, SwitchControl],
  template: `
    @if (client?.textSettings) {
      <fieldset>
        <legend>Text editing</legend>
        <div class="text-setting-row">
          <label dpSwitch [checked]="enabled()" [disabled]="!loaded() || saving()" descriptionId="automatic-rewriting-help"
            (checkedChange)="save($event)">Automatically rewrite card text with Codex</label>
          <p id="automatic-rewriting-help">When enabled, Codex automatically improves card titles and descriptions and updates story types during runs for all cards in this project. You can still use the AI buttons to rewrite fields manually.</p>
        </div>
        <div class="text-setting-row sub-option">
          <label dpSwitch [checked]="approval()" [disabled]="!loaded() || saving() || !enabled()" descriptionId="rewrite-approval-help"
            (checkedChange)="save($event, 'require_approval')">Apply changes only after approval</label>
          <p id="rewrite-approval-help">Review the before/after comparison on each card, then approve or reject the proposal. Manual AI buttons are unaffected.</p>
        </div>
        <div class="text-setting-row">
          <label dpSwitch [checked]="restrictTitles()" [disabled]="!loaded() || saving()" descriptionId="restrict-title-rewrites-help"
            (checkedChange)="save($event, 'restrict_title_rewrites')">Protect existing card titles from AI edits</label>
          <p id="restrict-title-rewrites-help">AI can suggest a title when you create a card or use Rewrite with AI. Codex keeps the saved title during runs and connected tool edits.</p>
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
    p { margin: 12px 0 0; font-size: 12px; line-height: 1.5; }
    .text-setting-row p { margin-inline-start: calc(2.5rem + 8px); overflow-wrap: anywhere; }
    .sub-option { margin: 12px 0 12px 24px; }
    .sub-option label { min-height: 44px; }
    .sub-option p { margin-block-start: 0; }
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

  async save(enabled: boolean, key: 'automatic_rewriting' | 'restrict_title_rewrites' | 'require_approval' = 'automatic_rewriting'): Promise<void> {
    if (!this.client?.textSettings || !this.loaded() || this.saving()) return;
    if (key === 'require_approval' && !this.enabled()) return;
    const settings = { automatic_rewriting: this.enabled(), restrict_title_rewrites: this.restrictTitles(), require_approval: this.approval(), [key]: enabled };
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
