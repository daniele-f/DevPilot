import { A11yModule } from '@angular/cdk/a11y';
import { Component, DestroyRef, OnChanges, SimpleChanges, inject, input, output, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { validateCardTitle } from '../core/models';
import { message } from '../core/store';
import { RewriteHighlight } from './rewrite-highlight';
import { Icon } from './icon';

@Component({
  selector: 'dp-missing-title-dialog',
  imports: [A11yModule, RewriteHighlight, Icon],
  styles: `
    :host { position: fixed; inset: 0; z-index: 70; }
    .project-modal { position: relative; box-sizing: border-box; width: 760px; max-width: 100%; }
    h2 { padding-right: 44px; }
    .dialog-close { position: absolute; top: 18px; right: 18px; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 8px; }
    footer { flex-wrap: wrap; align-items: center; }
    .generation-status { margin: 0 auto 0 0; }
    .title-only { border-color: var(--accent); color: var(--accent); }
    button[aria-disabled="true"] { cursor: default; opacity: .45; }
    .suggestion-section + .suggestion-section { margin-top: 28px; }
    .suggestion-label { margin: 0 0 10px; }
    .suggestion-row { display: grid; grid-template-columns: minmax(0, 1fr); }
    .suggestion-row > p { margin: 0; }
    .suggested-text { box-sizing: border-box; min-height: 56px; white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--input); font: inherit; line-height: 1.6; }
    .generating-dots { display: inline-flex; margin-left: 2px; }
    .generating-dots span { animation: generating-dot 1.2s ease-in-out infinite; }
    .generating-dots span:nth-child(2) { animation-delay: .2s; }
    .generating-dots span:nth-child(3) { animation-delay: .4s; }
    @keyframes generating-dot { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .generating-dots span { animation: none; } }
  `,
  template: `
    <div class="modal-backdrop" (keydown)="onKeydown($event)"
      (pointerdown)="backdropPressed = $event.target === $event.currentTarget"
      (pointerup)="backdropPressed = backdropPressed && $event.target === $event.currentTarget"
      (pointercancel)="backdropPressed = false" (click)="onBackdropClick($event)">
      <section class="project-modal" role="dialog" aria-modal="true"
        aria-labelledby="missing-title-heading" aria-describedby="missing-title-message"
        cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
        <h2 id="missing-title-heading">Give this story a title</h2>
        <button type="button" class="icon-button dialog-close" aria-label="Close dialog" title="Close" aria-keyshortcuts="Escape" (click)="cancel()"><dp-icon name="close" /></button>
        <p id="missing-title-message">A title is needed before saving. AI can suggest one and rewrite your description. Use both suggestions, or use only the title and keep your original description.</p>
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
              <p class="suggested-text"><dp-rewrite-highlight original="" [text]="suggestion()" [highlightAll]="true" /></p>
            </div>
            </section>
          }
          @if (descriptionSuggestion()) {
            <section class="suggestion-section" aria-label="Description suggestion">
            <p class="muted suggestion-label">Rewritten description</p>
            <div class="suggestion-row">
              <p class="suggested-text"><dp-rewrite-highlight [original]="descriptionOriginal()" [text]="descriptionSuggestion()" /></p>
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
          <button type="button" class="secondary" aria-keyshortcuts="Escape" (click)="cancel()">Cancel</button>
          @if (suggestion()) {
            <button type="button" class="secondary title-only" [attr.aria-disabled]="working()" (click)="useTitle(false)">{{ creating() ? 'Create with title only' : 'Continue with title only' }}</button>
          }
          <button type="button" class="primary" cdkFocusInitial (click)="suggestion() ? useTitle() : generate()"
            [attr.aria-disabled]="working() || (suggestion() ? !descriptionSuggestion() : !description().trim() || !client?.rewrite || !projectId())"
            aria-keyshortcuts="Enter Control+Enter">
            @if (suggestion()) { {{ creating() ? 'Create with title and description' : 'Continue with title and description' }} }
            @else { {{ error() ? 'Try again' : 'Generate with AI' }} }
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
  readonly accepted = output<{ title: string; description?: string }>();
  readonly cancelled = output<void>();
  readonly working = signal(false);
  readonly suggestion = signal('');
  readonly descriptionSuggestion = signal('');
  readonly descriptionOriginal = signal('');
  readonly error = signal('');
  protected backdropPressed = false;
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
  onBackdropClick(event: MouseEvent): void {
    const dismiss = this.backdropPressed && event.target === event.currentTarget;
    this.backdropPressed = false;
    if (dismiss) this.cancel(event);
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
  useTitle(includeDescription = true): void {
    if (this.settled || this.working() || !this.suggestion() || (includeDescription && !this.descriptionSuggestion())) return;
    this.settled = true;
    this.accepted.emit(includeDescription
      ? { title: this.suggestion(), description: this.descriptionSuggestion() }
      : { title: this.suggestion() });
  }
  onKeydown(event: KeyboardEvent): void {
    // Keep dialog keys away from document-level shortcuts without blocking native
    // Tab navigation, button activation, or dialog scrolling.
    event.stopPropagation();
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) this.cancel();
      return;
    }
    if (event.target instanceof HTMLButtonElement && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
      if (keys.includes(event.key)) {
        const buttons = Array.from(event.target.closest('footer')?.querySelectorAll<HTMLButtonElement>('button') ?? []);
        const index = buttons.indexOf(event.target);
        if (index >= 0) {
          event.preventDefault();
          const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
          buttons[next].focus();
        }
        return;
      }
    }
    if (event.key !== 'Enter') return;
    if (event.repeat) { event.preventDefault(); return; }
    if (event.altKey || event.shiftKey || event.metaKey) return;
    // Enter activates the focused control; Ctrl+Enter always uses the primary action.
    const target = event.target instanceof Element ? event.target.closest('button, a') : null;
    if (!event.ctrlKey && target?.matches('button, a')) return;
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
