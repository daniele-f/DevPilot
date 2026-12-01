import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, signal, viewChild, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CODEX_RUNS, ForkOptions } from '../core/codex-runs';
import { Item } from '../core/models';
import { message } from '../core/store';
import { ErrorNotice } from './error-notice';
import { MarkdownField } from './markdown-field';
import { RichMarkdownEditor } from './rich-markdown-editor';

@Component({
  selector: 'dp-fork-story-dialog',
  imports: [FormsModule, ErrorNotice, MarkdownField, RichMarkdownEditor],
  template: `
    <dialog #dialog aria-labelledby="fork-title" (cancel)="cancel($event)" (close)="cancelled.emit()">
      <form (ngSubmit)="submit()" aria-labelledby="fork-title" ngNativeValidate>
        <h2 id="fork-title">Fork story</h2>
        <p class="muted">Explore a different path from #{{source().card_number}}. The new story gets its own branch and worktree, with fresh notes and history.</p>
        <label for="fork-name">Title (required)</label>
        <input id="fork-name" name="title" [(ngModel)]="title" required maxlength="200" autofocus [disabled]="busy() || loading() || !options()" />
        <label for="fork-description">Description</label>
        <dp-markdown-field label="Description">
          <textarea dpRichMarkdown [richMarkdownKey]="'fork:' + source().id" id="fork-description" name="description" [(ngModel)]="description" maxlength="20000" rows="5" [disabled]="busy() || loading() || !options()"></textarea>
        </dp-markdown-field>
        @if (loading()) { <p class="muted" role="status">Checking starting code<span class="loading-dots" aria-hidden="true">…</span></p> }
        @if (options()?.ask) {
          <fieldset [disabled]="busy() || loading()">
            <legend>Include changes made since the latest commit?</legend>
            <div class="choice"><input id="fork-current" type="radio" name="snapshot" [(ngModel)]="snapshot" value="current" required /><label for="fork-current">Include changes — copy the current code, including uncommitted changes.</label></div>
            <div class="choice"><input id="fork-committed" type="radio" name="snapshot" [(ngModel)]="snapshot" value="committed" required /><label for="fork-committed">Exclude changes — copy the code at the latest commit on this card’s branch.</label></div>
          </fieldset>
          <p class="muted">Both options retain all committed progress on the source branch and leave the original card’s code unchanged.</p>
        }
        <p class="muted">Acceptance criteria carry over unchecked. Ignored files, such as dependencies and local settings, are excluded. Your source story stays unchanged.</p>
        @if (error()) {
          <dp-error-notice [error]="error()" />
          <button type="button" class="secondary" [disabled]="busy() || loading()" title="Unavailable while starting-code options are loading" (click)="loadOptions()">Reload starting-code options</button>
        }
        <footer><button type="button" class="secondary" [disabled]="busy()" title="Unavailable while the fork is being created" (click)="dialog.close()">Cancel</button>
          <button type="submit" class="primary" [disabled]="busy() || loading() || !options()" title="Load starting-code options before creating the fork">@if (busy()) { <span>Forking<span class="loading-dots" aria-hidden="true">…</span></span> } @else { Create fork }</button></footer>
      </form>
    </dialog>`,
  styles: `
    dialog { margin: auto; width: min(38rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); padding: 1.5rem; border: 1px solid var(--border); border-radius: 12px; background: var(--panel); color: var(--text); }
    dialog:modal { overscroll-behavior: contain; }
    dialog::backdrop { background: rgb(0 0 0 / 60%); overflow: hidden; overscroll-behavior: contain; }
    form { display: grid; gap: .75rem; }
    h2, p { margin: 0; }
    fieldset { margin: .5rem 0 0; padding: .75rem; border: 1px solid var(--border); }
    .choice { display: flex; align-items: center; gap: .65rem; min-height: 3rem; }
    .choice input { width: auto; accent-color: var(--accent); }
    .choice label { cursor: pointer; }
    input, textarea { font: inherit; min-width: 0; width: 100%; }
    footer { display: flex; justify-content: flex-end; gap: .75rem; margin-top: .5rem; }
  `,
})
export class ForkStoryDialog implements OnInit {
  readonly source = input.required<Item>();
  readonly created = output<Item>();
  readonly cancelled = output<void>();
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly options = signal<ForkOptions | null>(null);
  readonly error = signal('');
  private readonly client = inject(CODEX_RUNS);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  title = '';
  description = '';
  snapshot = 'current';
  private defaultsLoaded = false;
  private destroyed = false;
  constructor() {
    inject(DestroyRef).onDestroy(() => { this.destroyed = true; });
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }
  ngOnInit(): void { void this.loadOptions(); }
  async loadOptions(): Promise<void> {
    if (this.busy() || this.loading()) return;
    this.loading.set(true); this.error.set('');
    try {
      if (!this.client.forkOptions) throw new Error('Restart DevPilot to load the fork options.');
      const options = await this.client.forkOptions(this.source().id);
      if (this.destroyed) return;
      this.options.set(options);
      if (!this.defaultsLoaded) { this.title = options.title; this.description = options.description; this.defaultsLoaded = true; }
      this.snapshot = options.include_uncommitted ? 'current' : 'committed';
    } catch (error) { if (!this.destroyed) this.error.set(message(error)); }
    finally { if (!this.destroyed) this.loading.set(false); }
  }
  cancel(event: Event): void { event.stopPropagation(); if (this.busy()) event.preventDefault(); }
  async submit(): Promise<void> {
    const options = this.options();
    if (this.busy() || this.loading() || !options) return;
    this.busy.set(true); this.error.set('');
    try {
      const fork = await this.client.fork!(this.source().id, { title: this.title, description: this.description, include_uncommitted: this.snapshot === 'current',
        expected_head: options.source_head, expected_has_uncommitted: options.has_uncommitted });
      if (!this.destroyed) this.created.emit(fork);
    } catch (error) { if (!this.destroyed) this.error.set(message(error)); }
    finally { if (!this.destroyed) this.busy.set(false); }
  }
}
