import { Component, DestroyRef, OnChanges, SimpleChanges, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CODEX_RUNS, CodexModel } from '../core/codex-runs';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { message } from '../core/store';
import { ErrorNotice } from './error-notice';

@Component({
  selector: 'dp-codex-model-picker',
  host: { '[class.compact]': 'compact()' },
  imports: [FormsModule, ErrorNotice],
  template: `
    @if (client?.modelPreference) {
      <label>
        <span [class.sr-only]="compact()">{{ storyModel() ? 'AI model' : 'Default AI model' }}</span>
        <select #select [ngModel]="selected()" [ngModelOptions]="{standalone: true}"
          [disabled]="disabled() || (!draftMode() && !loaded()) || saving()" (ngModelChange)="save($event, select)">
          <option value="">{{ defaultOptionLabel() }}</option>
          @if (selected() && !hasSelectedOption()) {
            <option [value]="selected()" disabled>{{ selected() }}</option>
          }
          @for (model of models(); track model.id) {
            <option [value]="model.id">{{ model.label }}</option>
          }
        </select>
      </label>
      @if (preview()) {
        <small class="muted">The preview offers sample models and saves changes here only.</small>
      }
      @if (loadingModels()) { <small class="muted" role="status">Loading models<span class="loading-dots" aria-hidden="true">…</span></small> }
      @if (saving()) { <small class="muted" role="status">Saving model<span class="loading-dots" aria-hidden="true">…</span></small> }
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
    :host(.compact) label { display: flex; align-items: flex-end; margin: 0; font-size: .875rem; }
    :host(.compact) select {
      width: auto;
      max-width: 100%;
      min-height: 32px;
      padding: 4px 8px;
      border-color: transparent;
      background: transparent;
      font: inherit;
    }
    :host(.compact) select:hover:not(:disabled) { background: var(--hover); }
    :host(.compact) small { text-align: end; }
    small { display: block; margin-top: 4px; }
  `],
})
export class CodexModelPicker implements OnChanges {
  readonly projectId = input.required<string>();
  readonly itemId = input<string>();
  readonly compact = input(false);
  readonly disabled = input(false);
  readonly draftModel = input<string | null>();
  readonly draftModelChange = output<string | null>();
  protected readonly draftMode = computed(() => this.draftModel() !== undefined);
  protected readonly storyModel = computed(() => this.draftMode() || !!this.itemId());
  protected readonly client = inject(CODEX_RUNS, { optional: true });
  protected readonly preview = inject(PREVIEW_CONTEXT);
  protected readonly models = signal<CodexModel[]>([]);
  private readonly savedModel = signal('');
  private readonly projectDefault = signal<string | null | undefined>(undefined);
  protected readonly selected = computed(() => this.draftMode() ? this.draftModel() ?? '' : this.savedModel());
  protected readonly defaultOptionLabel = computed(() => {
    if (!this.storyModel()) return 'Use Codex default';
    const model = this.projectDefault();
    if (model === undefined) return 'Use project default';
    if (model === null) return 'Codex default';
    const label = this.models().find(option => option.id === model)?.label ?? model;
    return `${label} (project default)`;
  });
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
    this.savedModel.set('');
    this.projectDefault.set(undefined);
    this.models.set([]);
    this.loaded.set(false);
    this.saving.set(false);
    this.error.set('');
    if (!this.client?.modelPreference) return;
    if (!this.draftMode()) void this.loadPreference(version);
    if (this.compact() && this.itemId()) void this.loadProjectDefault(version);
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
      this.savedModel.set(value.model ?? '');
      this.loaded.set(true);
    } catch (error) {
      if (version === this.version) this.error.set(message(error));
    }
  }

  private async loadProjectDefault(version: number): Promise<void> {
    try {
      const value = await this.client?.modelPreference?.('projects', this.projectId());
      if (value && version === this.version) this.projectDefault.set(value.model);
    } catch {
      // The story preference can still be edited without the inherited label.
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
    if (!this.client?.modelPreference || this.saving() || this.disabled()) return;
    if (this.draftMode()) {
      this.draftModelChange.emit(value || null);
      return;
    }
    if (!this.loaded()) return;
    const version = this.version;
    const id = this.itemId();
    this.saving.set(true);
    this.error.set('');
    try {
      const saved = await this.client.modelPreference(id ? 'items' : 'projects', id ?? this.projectId(), value || null);
      if (version === this.version) this.savedModel.set(saved.model ?? '');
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
