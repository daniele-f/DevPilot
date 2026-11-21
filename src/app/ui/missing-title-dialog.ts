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
    footer { flex-wrap: wrap; align-items: center; }
    .generation-status { margin: 0 auto 0 0; }
    .suggestion-section + .suggestion-section { margin-top: 28px; }
    .suggestion-label { margin: 0 0 10px; }
    .suggestion-row { display: grid; grid-template-columns: minmax(0, 1fr); }
    .suggestion-row > p { margin: 0; }
    .suggested-text { box-sizing: border-box; min-height: 56px; max-height: 30dvh; overflow-y: auto; overscroll-behavior: contain; white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--input); font: inherit; line-height: 1.6; }
    .generating-dots { display: inline-flex; margin-left: 2px; }
    .generating-dots span { animation: generating-dot 1.2s ease-in-out infinite; }
    .generating-dots span:nth-child(2) { animation-delay: .2s; }
    .generating-dots span:nth-child(3) { animation-delay: .4s; }
    @keyframes generating-dot { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .generating-dots span { animation: none; } }
  `,
  template: `
    <div class="modal-backdrop" (keydown.escape)="cancel($event)" (keydown)="onKeydown($event)">
      <section class="project-modal" role="dialog" aria-modal="true"
        aria-labelledby="missing-title-heading" aria-describedby="missing-title-message"
        cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
        <h2 id="missing-title-heading">Give this story a title</h2>
        <p id="missing-title-message">A title is needed before saving. AI can suggest one and rewrite your description. Confirm to use both suggestions, or cancel to keep your draft.</p>
        @if (!description().trim()) {
          <p class="muted">Add a description first so AI has something to work from, or enter a title yourself.</p>
        } @else if (!client?.rewrite) {
          <p class="muted">AI title generation is unavailable here. You can enter a title yourself.</p>
        }
        <div aria-live="polite" [attr.aria-busy]="working()">
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          @if (suggestion()) {
            <section class="suggestion-section" aria-label="Title suggestion">
            <p class="muted suggestion-label">Suggested title</p>
            <div class="suggestion-row">
              <p class="suggested-text" tabindex="0" role="region" aria-label="Suggested title"><dp-rewrite-highlight original="" [text]="suggestion()" [highlightAll]="true" /></p>
            </div>
            </section>
          }
          @if (descriptionSuggestion()) {
            <section class="suggestion-section" aria-label="Description suggestion">
            <p class="muted suggestion-label">Rewritten description</p>
            <div class="suggestion-row">
              <p class="suggested-text" tabindex="0" role="region" aria-label="Rewritten description"><dp-rewrite-highlight [original]="descriptionOriginal()" [text]="descriptionSuggestion()" /></p>
            </div>
            </section>
          }
        </div>
        @if (error() && previewContext(); as preview) {
          <p class="muted"><a [href]="preview.mainUrl">Open main workspace</a></p>
        }
        <footer>
          <p class="generation-status" role="status" aria-live="polite">
            @if (working()) {
              Generating suggestions<span class="generating-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
            }
          </p>
          <button type="button" class="secondary" (click)="cancel()">Cancel</button>
          <button type="button" class="primary" cdkFocusInitial (click)="suggestion() ? useTitle() : generate()"
            [disabled]="working() || (suggestion() ? !descriptionSuggestion() : !description().trim() || !client?.rewrite || !projectId())"
            aria-keyshortcuts="Enter Control+Enter">
            @if (suggestion()) { {{ creating() ? 'Confirm and create story' : 'Confirm and continue' }} }
            @else { {{ error() ? 'Try again' : 'Generate title with AI' }} }
          </button>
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
  readonly accepted = output<{ title: string; description: string }>();
  readonly cancelled = output<void>();
  readonly working = signal(false);
  readonly suggestion = signal('');
  readonly descriptionSuggestion = signal('');
  readonly descriptionOriginal = signal('');
  readonly error = signal('');
  private controller: AbortController | null = null;
  private generation: { project: string; id: string } | null = null;
  private version = 0;
  private settled = false;
  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }
  ngOnChanges(changes: SimpleChanges): void {
    if (!['projectId', 'description'].some(key => changes[key] && !changes[key].firstChange)) return;
    this.stop();
    this.working.set(false);
    this.suggestion.set('');
    this.descriptionSuggestion.set('');
    this.error.set('The story changed. Generate a title from the latest description or enter one yourself.');
  }
  async generate(): Promise<void> {
    if (this.settled || this.working() || !this.client?.rewrite || !this.description().trim() || !this.projectId()) return;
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
    if (this.settled) return;
    this.settled = true;
    this.stop();
    this.working.set(false);
    this.suggestion.set('');
    this.descriptionSuggestion.set('');
    this.cancelled.emit();
  }
  useTitle(): void {
    if (this.settled || this.working() || !this.suggestion() || !this.descriptionSuggestion()) return;
    this.settled = true;
    this.accepted.emit({ title: this.suggestion(), description: this.descriptionSuggestion() });
  }
  onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.repeat) { event.preventDefault(); return; }
    if (event.altKey || event.shiftKey || event.metaKey) return;
    // Preserve native keyboard activation of Cancel and navigation links.
    const target = event.target instanceof Element ? event.target.closest('button, a') : null;
    if (!event.ctrlKey && target?.matches('button.secondary, a')) return;
    event.preventDefault();
    if (this.suggestion()) this.useTitle();
    else void this.generate();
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
