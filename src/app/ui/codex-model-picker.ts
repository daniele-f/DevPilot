import { Component, DestroyRef, OnChanges, SimpleChanges, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CODEX_RUNS, CodexModel } from '../core/codex-runs';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { message } from '../core/store';
import { ErrorNotice } from './error-notice';

@Component({
  selector: 'dp-codex-model-picker',
  imports: [FormsModule, ErrorNotice],
  template: `
    @if (client?.modelPreference && !preview()) {
      <label>
        {{ itemId() ? 'AI model' : 'Default AI model' }}
        <select #select [ngModel]="selected()" [ngModelOptions]="{standalone: true}"
          [disabled]="disabled() || !loaded() || saving()" (ngModelChange)="save($event, select)">
          <option value="">{{ itemId() ? 'Use project default' : 'Use Codex default' }}</option>
          @if (selected() && !hasSelectedOption()) {
            <option [value]="selected()" disabled>{{ selected() }}</option>
          }
          @for (model of models(); track model.id) {
            <option [value]="model.id">{{ model.label }}</option>
          }
        </select>
      </label>
      @if (loadingModels()) { <small class="muted" role="status">Loading models…</small> }
      @if (saving()) { <small class="muted" role="status">Saving model…</small> }
      @if (error()) { <dp-error-notice context="Couldn’t load or save the model preference." [error]="error()" /> }
      @if (catalogError()) {
        <dp-error-notice context="Couldn’t load available models." [error]="catalogError()" />
        <button type="button" class="text-button" (click)="loadModels()">Retry</button>
      }
    }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    select { width: 100%; max-width: 360px; }
    small { display: block; margin-top: 4px; }
  `],
})
export class CodexModelPicker implements OnChanges {
  readonly projectId = input.required<string>();
  readonly itemId = input<string>();
  readonly disabled = input(false);
  protected readonly client = inject(CODEX_RUNS, { optional: true });
  protected readonly preview = inject(PREVIEW_CONTEXT);
  protected readonly models = signal<CodexModel[]>([]);
  protected readonly selected = signal('');
  protected readonly loadingModels = signal(false);
  protected readonly loaded = signal(false);
  readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly catalogError = signal('');
  private version = 0;

  constructor() { inject(DestroyRef).onDestroy(() => this.version++); }

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['projectId'] && !changes['itemId']) return;
    const version = ++this.version;
    this.selected.set('');
    this.models.set([]);
    this.loaded.set(false);
    this.saving.set(false);
    this.error.set('');
    if (!this.client?.modelPreference || this.preview()) return;
    void this.loadPreference(version);
    void this.loadModels();
  }

  protected hasSelectedOption(): boolean {
    return this.models().some(model => model.id === this.selected());
  }

  private async loadPreference(version: number): Promise<void> {
    const id = this.itemId();
    try {
      const value = await this.client?.modelPreference?.(id ? 'items' : 'projects', id ?? this.projectId());
      if (!value || version !== this.version) return;
      this.selected.set(value.model ?? '');
      this.loaded.set(true);
    } catch (error) {
      if (version === this.version) this.error.set(message(error));
    }
  }

  protected async loadModels(): Promise<void> {
    const version = this.version;
    this.loadingModels.set(true);
    this.catalogError.set('');
    try {
      const models = await this.client?.models?.(this.projectId());
      if (version === this.version) this.models.set(models ?? []);
    } catch (error) {
      if (version === this.version) this.catalogError.set(message(error));
    } finally {
      if (version === this.version) this.loadingModels.set(false);
    }
  }

  protected async save(value: string, select: HTMLSelectElement): Promise<void> {
    if (!this.client?.modelPreference || !this.loaded() || this.saving() || this.disabled()) return;
    const version = this.version;
    const id = this.itemId();
    this.saving.set(true);
    this.error.set('');
    try {
      const saved = await this.client.modelPreference(id ? 'items' : 'projects', id ?? this.projectId(), value || null);
      if (version === this.version) this.selected.set(saved.model ?? '');
    } catch (error) {
      if (version === this.version) {
        select.value = this.selected();
        this.error.set(message(error));
      }
    } finally {
      if (version === this.version) this.saving.set(false);
    }
  }
}
