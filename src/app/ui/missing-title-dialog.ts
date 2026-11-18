import { A11yModule } from '@angular/cdk/a11y';
import { Component, DestroyRef, OnChanges, SimpleChanges, inject, input, output, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { validateCardTitle } from '../core/models';
import { message } from '../core/store';
import { RewriteHighlight } from './rewrite-highlight';

@Component({
  selector: 'dp-missing-title-dialog',
  imports: [A11yModule, RewriteHighlight],
  styles: `
    :host { position: fixed; inset: 0; z-index: 70; }
    .project-modal { box-sizing: border-box; width: 760px; max-width: 100%; }
    footer { flex-wrap: wrap; }
    .suggestion-section + .suggestion-section { margin-top: 28px; }
    .suggestion-label { margin: 0 0 10px; }
    .suggestion-row { display: grid; grid-template-columns: minmax(0, 1fr) 100px; align-items: center; gap: 10px; }
    .suggestion-row > p { margin: 0; }
    .suggestion-row > button { box-sizing: border-box; width: 100%; height: 40px; min-height: 40px; padding: 8px 10px; font-size: 14px; line-height: 20px; white-space: nowrap; }
    .suggested-text { box-sizing: border-box; min-height: 56px; max-height: 30dvh; overflow-y: auto; overscroll-behavior: contain; white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--input); font: inherit; line-height: 1.6; }
    .generating-dots { display: inline-flex; margin-left: 2px; }
    .generating-dots span { animation: generating-dot 1.2s ease-in-out infinite; }
    .generating-dots span:nth-child(2) { animation-delay: .2s; }
    .generating-dots span:nth-child(3) { animation-delay: .4s; }
    @keyframes generating-dot { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .generating-dots span { animation: none; } }
  `,
  template: `
    <div class="modal-backdrop" (keydown.escape)="cancel($event)">
      <section class="project-modal" role="dialog" aria-modal="true"
        aria-labelledby="missing-title-heading" aria-describedby="missing-title-message"
        cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
        <h2 id="missing-title-heading">Give this story a title</h2>
        <p id="missing-title-message">A title is needed before saving. AI can suggest one and rewrite your description. You choose whether to replace the description.</p>
        @if (!description().trim()) {
          <p class="muted">Add a description first so AI has something to work from, or enter a title yourself.</p>
        } @else if (!client?.rewrite) {
          <p class="muted">AI title generation is unavailable here. You can enter a title yourself.</p>
        }
        <div aria-live="polite" [attr.aria-busy]="working()">
          @if (working()) {
            <p role="status">Generating suggestions<span class="generating-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span></p>
          }
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          @if (suggestion()) {
            <section class="suggestion-section" aria-label="Title suggestion">
            <p class="muted suggestion-label">Suggested title</p>
            <div class="suggestion-row">
              <p class="suggested-text" tabindex="0" role="region" aria-label="Suggested title"><dp-rewrite-highlight original="" [text]="suggestion()" [highlightAll]="true" /></p>
              <button type="button" class="primary" (click)="confirmTitle()" [disabled]="working() || titleConfirmed()"
                [attr.aria-label]="titleConfirmed() ? 'Title confirmed' : 'Confirm title'">Confirm</button>
            </div>
            </section>
          } @else {
            <button type="button" class="primary" (click)="generate()"
              [disabled]="working() || !description().trim() || !client?.rewrite || !projectId()">
              {{ error() ? 'Try again' : 'Generate title with AI' }}
            </button>
          }
          @if (descriptionSuggestion()) {
            <section class="suggestion-section" aria-label="Description suggestion">
            <p class="muted suggestion-label">Rewritten description</p>
            <div class="suggestion-row">
              <p class="suggested-text" tabindex="0" role="region" aria-label="Rewritten description"><dp-rewrite-highlight [original]="descriptionOriginal()" [text]="descriptionSuggestion()" /></p>
              <button type="button" class="primary" (click)="replaceDescription()" [disabled]="working() || descriptionReplaced()"
                [attr.aria-label]="descriptionReplaced() ? 'Description confirmed' : 'Confirm description'">Confirm</button>
            </div>
            </section>
          }
        </div>
        @if (error() && previewContext(); as preview) {
          <p class="muted"><a [href]="preview.mainUrl">Open main workspace</a></p>
        }
        <footer>
          <button type="button" class="secondary" cdkFocusInitial (click)="cancel()">Cancel</button>
          <button type="button" class="primary" (click)="useTitle()" [disabled]="working() || !titleConfirmed()">{{ creating() ? 'Create Story' : 'Continue' }}</button>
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
  readonly creating = input(true);
  readonly accepted = output<string>();
  readonly titleAccepted = output<string>();
  readonly descriptionAccepted = output<string>();
  readonly cancelled = output<void>();
  readonly working = signal(false);
  readonly suggestion = signal('');
  readonly titleConfirmed = signal(false);
  readonly descriptionSuggestion = signal('');
  readonly descriptionOriginal = signal('');
  readonly descriptionReplaced = signal(false);
  readonly error = signal('');
  private controller: AbortController | null = null;
  private generation: { project: string; id: string } | null = null;
  private version = 0;
  private expectedDescription: string | null = null;
  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }
  ngOnChanges(changes: SimpleChanges): void {
    if (!['projectId', 'description'].some(key => changes[key] && !changes[key].firstChange)) return;
    const selfApplied = !changes['projectId'] && changes['description']?.currentValue === this.expectedDescription;
    this.expectedDescription = null;
    if (selfApplied) return;
    this.stop();
    this.working.set(false);
    this.suggestion.set('');
    this.titleConfirmed.set(false);
    this.descriptionSuggestion.set('');
    this.descriptionReplaced.set(false);
    this.error.set('The story changed. Generate a title from the latest description or enter one yourself.');
  }
  async generate(): Promise<void> {
    if (this.working() || !this.client?.rewrite || !this.description().trim() || !this.projectId()) return;
    const version = ++this.version;
    const original = this.description();
    this.descriptionOriginal.set(original);
    const controller = this.controller = new AbortController();
    // Unlike randomUUID, getRandomValues is also available on local HTTP origins.
    const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    const generation = this.generation = { project: this.projectId(), id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` };
    this.error.set('');
    this.working.set(true);
    try {
      const result = await this.client.rewrite(generation.project, 'description', original, controller.signal, generation.id, true);
      if (version === this.version) {
        const title = validateCardTitle(result.title ?? '');
        if (!result.text.trim() || result.text.length > 20000) throw new Error('The rewritten description was empty or too long. Try again.');
        this.suggestion.set(title);
        this.descriptionSuggestion.set(result.text);
      }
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
    if (this.working() || !this.titleConfirmed() || !this.suggestion()) return;
    this.accepted.emit(this.suggestion());
  }
  confirmTitle(): void {
    if (this.working() || !this.suggestion() || this.titleConfirmed()) return;
    this.titleConfirmed.set(true);
    this.titleAccepted.emit(this.suggestion());
  }
  replaceDescription(): void {
    if (this.working() || !this.descriptionSuggestion() || this.descriptionReplaced()) return;
    this.expectedDescription = this.descriptionSuggestion();
    this.descriptionReplaced.set(true);
    this.descriptionAccepted.emit(this.descriptionSuggestion());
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
