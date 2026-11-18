import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { message } from '../core/store';

@Component({
  selector: 'dp-rewrite-text',
  template: `
    @if (client?.rewrite && !previewContext()) {
      <button type="button" class="text-button" [attr.aria-label]="'Rewrite ' + label() + ' using AI'"
        [disabled]="disabled() || working() || !projectId() || !text().trim()"
        (click)="rewrite()">{{working() ? 'Rewriting...' : 'Rewrite with AI'}}</button>
      @if (error()) { <p class="error" role="alert">{{error()}}</p> }
      @if (suggestion(); as preview) {
        <section class="rewrite-preview" [attr.aria-label]="label() + ' rewrite preview'" aria-live="polite">
          <strong>AI rewrite preview</strong>
          <p class="rewrite-content">{{preview.text}}</p>
          @if (stale()) { <p role="status">The original text changed. Generate a new rewrite to use your latest draft.</p> }
          <div class="rewrite-actions">
            <button type="button" class="secondary" [disabled]="disabled() || stale() || working()" (click)="accept()">Accept rewrite</button>
            <button type="button" class="text-button" (click)="suggestion.set(null)">Discard</button>
          </div>
        </section>
      }
      @if (working()) { <span class="muted" role="status">Preparing a suggestion. Your draft is unchanged.</span> }
    }
  `,
  host: { '(keydown)': '$event.stopPropagation()' },
  styles: [`
    :host { display: block; min-width: 0; max-width: 100%; }
    .rewrite-preview { border: 1px solid var(--border); border-radius: 8px; padding: 12px; margin: 8px 0; }
    .rewrite-content { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 18rem; overflow-y: auto; }
    .rewrite-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  `],
})
export class RewriteText {
  readonly client = inject(CODEX_RUNS, { optional: true });
  readonly previewContext = inject(PREVIEW_CONTEXT);
  readonly projectId = input('');
  readonly context = input('');
  readonly field = input.required<'title' | 'description' | 'criterion' | 'note'>();
  readonly label = input.required<string>();
  readonly text = input.required<string>();
  readonly disabled = input(false);
  readonly accepted = output<string>();
  readonly working = signal(false);
  readonly error = signal('');
  readonly suggestion = signal<{ text: string; original: string; context: string; project: string } | null>(null);
  private destroyed = false;
  constructor() { inject(DestroyRef).onDestroy(() => { this.destroyed = true; }); }
  stale(): boolean {
    const preview = this.suggestion();
    return !!preview && (preview.original !== this.text() || preview.context !== this.context() || preview.project !== this.projectId());
  }
  async rewrite(): Promise<void> {
    if (!this.client?.rewrite || this.disabled() || this.working() || !this.text().trim() || !this.projectId()) return;
    const original = this.text(), context = this.context(), project = this.projectId();
    this.working.set(true); this.error.set(''); this.suggestion.set(null);
    try {
      const result = await this.client.rewrite(project, this.field(), original);
      if (!this.destroyed) this.suggestion.set({ text: result.text, original, context, project });
    } catch (error) { if (!this.destroyed) this.error.set(message(error)); }
    finally { if (!this.destroyed) this.working.set(false); }
  }
  accept(): void {
    const preview = this.suggestion();
    if (!preview || this.disabled() || this.stale() || this.working()) return;
    this.suggestion.set(null);
    this.accepted.emit(preview.text);
  }
}
