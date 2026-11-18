import { A11yModule } from '@angular/cdk/a11y';
import { Component, DestroyRef, OnChanges, SimpleChanges, inject, input, output, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { validateCardTitle } from '../core/models';
import { message } from '../core/store';

@Component({
  selector: 'dp-missing-title-dialog',
  imports: [A11yModule],
  styles: `
    :host { position: fixed; inset: 0; z-index: 70; }
    footer { flex-wrap: wrap; }
    .suggested-title { white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--input); }
  `,
  template: `
    <div class="modal-backdrop" (keydown.escape)="cancel($event)">
      <section class="project-modal" role="dialog" aria-modal="true"
        aria-labelledby="missing-title-heading" aria-describedby="missing-title-message"
        cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
        <h2 id="missing-title-heading">Give this story a title</h2>
        <p id="missing-title-message">A title is needed before saving. AI can suggest one from your description.</p>
        @if (!description().trim()) {
          <p class="muted">Add a description first so AI has something to work from, or enter a title yourself.</p>
        } @else if (!client?.rewrite) {
          <p class="muted">AI title generation is unavailable here. You can enter a title yourself.</p>
        }
        <div aria-live="polite" [attr.aria-busy]="working()">
          @if (working()) { <p role="status">Generating a title…</p> }
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          @if (suggestion()) { <p class="muted">Suggested title</p><p class="suggested-title">{{ suggestion() }}</p> }
        </div>
        @if (error() && previewContext(); as preview) {
          <p class="muted"><a [href]="preview.mainUrl">Open main workspace</a></p>
        }
        <footer>
          <button type="button" class="secondary" cdkFocusInitial (click)="cancel()">Enter title myself</button>
          @if (suggestion()) {
            <button type="button" class="primary" (click)="useTitle()" [disabled]="working()">Use title</button>
          } @else {
            <button type="button" class="primary" (click)="generate()"
              [disabled]="working() || !description().trim() || !client?.rewrite || !projectId()">
              {{ error() ? 'Try again' : 'Generate title with AI' }}
            </button>
          }
        </footer>
      </section>
    </div>
  `,
})
export class MissingTitleDialog implements OnChanges {
  readonly client = inject(CODEX_RUNS, { optional: true });
  readonly previewContext = inject(PREVIEW_CONTEXT);
  readonly projectId = input.required<string>();
  readonly description = input.required<string>();
  readonly accepted = output<string>();
  readonly cancelled = output<void>();
  readonly working = signal(false);
  readonly suggestion = signal('');
  readonly error = signal('');
  private controller: AbortController | null = null;
  private generation: { project: string; id: string } | null = null;
  private version = 0;
  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }
  ngOnChanges(changes: SimpleChanges): void {
    if (!Object.values(changes).some(change => !change.firstChange)) return;
    this.stop();
    this.working.set(false);
    this.suggestion.set('');
    this.error.set('The story changed. Generate a title from the latest description or enter one yourself.');
  }
  async generate(): Promise<void> {
    if (this.working() || !this.client?.rewrite || !this.description().trim() || !this.projectId()) return;
    const version = ++this.version;
    const controller = this.controller = new AbortController();
    // Unlike randomUUID, getRandomValues is also available on local HTTP origins.
    const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    const generation = this.generation = { project: this.projectId(), id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` };
    this.error.set('');
    this.working.set(true);
    try {
      const result = await this.client.rewrite(generation.project, 'description', this.description(), controller.signal, generation.id, true);
      if (version === this.version) this.suggestion.set(validateCardTitle(result.title ?? ''));
    } catch (error) {
      if (version === this.version) this.error.set(message(error));
    } finally {
      if (version === this.version) {
        this.working.set(false);
        this.controller = null;
        this.generation = null;
      }
    }
  }
  cancel(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.stop();
    this.cancelled.emit();
  }
  useTitle(): void {
    if (this.working() || !this.suggestion()) return;
    this.accepted.emit(this.suggestion());
  }
  private stop(): void {
    this.version++;
    this.controller?.abort();
    this.controller = null;
    const generation = this.generation;
    this.generation = null;
    if (generation && this.client?.cancelRewrite) {
      void this.client.cancelRewrite(generation.project, generation.id).catch(() => {});
    }
  }
}
