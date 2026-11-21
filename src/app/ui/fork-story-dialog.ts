import { Component, ElementRef, afterNextRender, inject, input, output, signal, viewChild, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CODEX_RUNS } from '../core/codex-runs';
import { Item } from '../core/models';
import { message } from '../core/store';
import { ErrorNotice } from './error-notice';

@Component({
  selector: 'dp-fork-story-dialog',
  imports: [FormsModule, ErrorNotice],
  template: `
    <dialog #dialog aria-labelledby="fork-title" (cancel)="cancel($event)" (close)="cancelled.emit()">
      <form (ngSubmit)="submit()" aria-labelledby="fork-title" ngNativeValidate>
        <h2 id="fork-title">Fork story</h2>
        <p class="muted">Explore a different path from #{{source().card_number}}. The new story gets its own branch and worktree, with fresh notes and history.</p>
        <label for="fork-name">Title (required)</label>
        <input id="fork-name" name="title" [(ngModel)]="title" required maxlength="200" autofocus [disabled]="busy()" />
        <label for="fork-description">Description</label>
        <textarea id="fork-description" name="description" [(ngModel)]="description" maxlength="20000" rows="5" [disabled]="busy()"></textarea>
        <fieldset [disabled]="busy()">
          <legend>Starting code (choose one)</legend>
          <div class="choice"><input id="fork-committed" type="radio" name="snapshot" [(ngModel)]="snapshot" value="committed" required /><label for="fork-committed">Latest committed code only</label></div>
          <div class="choice"><input id="fork-current" type="radio" name="snapshot" [(ngModel)]="snapshot" value="current" required /><label for="fork-current">Current code, including uncommitted edits</label></div>
        </fieldset>
        <p class="muted">Acceptance criteria carry over unchecked. Ignored files, such as dependencies and local settings, are excluded. Your source story stays unchanged.</p>
        @if (error()) { <dp-error-notice [error]="error()" /> }
        <footer><button type="button" class="secondary" [disabled]="busy()" (click)="dialog.close()">Cancel</button>
          <button type="submit" class="primary" [disabled]="busy()">{{busy() ? 'Forking…' : 'Create fork'}}</button></footer>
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
  readonly error = signal('');
  private readonly client = inject(CODEX_RUNS);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  title = '';
  description = '';
  snapshot = '';
  constructor() { afterNextRender(() => this.dialog().nativeElement.showModal()); }
  ngOnInit(): void { this.title = this.source().title; this.description = this.source().description; }
  cancel(event: Event): void { event.stopPropagation(); if (this.busy()) event.preventDefault(); }
  async submit(): Promise<void> {
    if (this.busy()) return;
    if (!this.snapshot) { this.error.set('Choose the starting code for this fork.'); return; }
    this.busy.set(true); this.error.set('');
    try {
      const fork = await this.client.fork!(this.source().id, { title: this.title, description: this.description, include_uncommitted: this.snapshot === 'current' });
      this.created.emit(fork);
    } catch (error) { this.error.set(message(error)); }
    finally { this.busy.set(false); }
  }
}
