import { Component, OnInit, inject, input, output, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import type { StashEntry, StashInspection, StashList, StashWorktree } from '../core/git-stashes';
import { message } from '../core/store';
import { ErrorNotice } from './error-notice';
import { ModalDialog } from './modal-dialog';
import { CardTimestamp } from './card-timestamp';
import { GitChangeBrowser } from './git-change-browser';

@Component({
  selector: 'dp-git-stash-dialog',
  imports: [ErrorNotice, ModalDialog, CardTimestamp, GitChangeBrowser],
  styleUrl: './git-stash-dialog.css',
  template: `
    <dialog dpModalDialog class="project-modal" aria-labelledby="git-stash-title" [class.with-diff]="inspection()?.files?.length"
      [attr.closedby]="busy() ? 'none' : 'closerequest'"
      (cancel)="$event.stopPropagation(); busy() && $event.preventDefault()"
      (close)="closed.emit()">
      <header>
        <h2 id="git-stash-title">{{blocking() ? 'Stash blocking changes' : 'Git stashes'}}</h2>
        <button type="button" class="secondary" autofocus [disabled]="busy()" (click)="closed.emit()">Close</button>
      </header>
      @if (blocking(); as worktree) {
        <p>Save changes from the worktree blocking the merge. After saving, return to the story and retry the merge yourself.</p>
        <p class="worktree-path"><strong>{{worktree.branch || 'Detached HEAD'}}</strong><br />{{worktree.path}}</p>
      } @else {
        <p>Stashes are shared by all worktrees in this repository. Saving or applying a stash affects only the selected worktree.</p>
        @if (data(); as list) {
          @if (list.entries.length) {
            <label for="git-stash-entry">Stash to inspect or apply</label>
            <select id="git-stash-entry" #entrySelect [value]="selectedEntry()?.hash ?? ''" [disabled]="busy()"
              (change)="inspect(entrySelect.value)">
              <option value="">Choose a stash</option>
              @for (entry of list.entries; track $index) {
                <option [value]="entry.hash">{{entry.subject}} ({{entry.hash.slice(0, 8)}})</option>
              }
            </select>
            @if (selectedEntry(); as entry) {
              <p class="stash-summary"><strong>{{ entry.subject }}</strong><br />
                <span class="muted">Saved <dp-card-timestamp [timestamp]="entry.date" /></span></p>
              @if (inspection(); as result) {
                @if (result.files.length) {
                  @defer (on immediate) {
                    <dp-git-change-browser variant="panel" [files]="result.files" [sourceKey]="'stash:' + entry.hash"
                      [readDiff]="readStashFile" [supportsFullFile]="false" [wrapByDefault]="true" [disabled]="!!busy()" />
                  } @loading (after 100ms) {
                    <p role="status">Loading diff viewer…</p>
                  } @error {
                    <dp-error-notice error="The diff viewer could not load. Reload the page and try again." />
                  }
                } @else if (result.fallbackPatch) {
                  <pre tabindex="0" role="region" aria-label="Stashed changes">{{result.fallbackPatch}}</pre>
                } @else { <p>No changes to show.</p> }
              }
            }
          } @else { <p class="muted">This repository has no stashes.</p> }
          @if (list.worktrees.length) {
            <label for="git-stash-worktree">Worktree for saving or applying changes</label>
            <select id="git-stash-worktree" #treeSelect [value]="selectedPath()" [disabled]="busy()" (change)="selectedPath.set(treeSelect.value)">
              <option value="">Choose a worktree</option>
              @for (tree of list.worktrees; track tree.path) {
                <option [value]="tree.path">{{tree.branch || 'Detached HEAD'}} — {{tree.path}}</option>
              }
            </select>
          } @else { <p>No worktrees with a committed HEAD are available. Commit the initial revision, then refresh.</p> }
        }
      }

      <form (submit)="$event.preventDefault(); save()">
        <label for="git-stash-message">Stash message (optional)</label>
        <input id="git-stash-message" type="text" #stashMessage maxlength="200" [value]="description()"
          [disabled]="busy() || !target()" (input)="description.set(stashMessage.value)" />
        <label class="untracked-option" for="git-stash-untracked">
          <input id="git-stash-untracked" type="checkbox" #untracked [checked]="includeUntracked()"
            [disabled]="busy() || !target()" (change)="includeUntracked.set(untracked.checked)" />
          Include untracked files when saving
        </label>
        <footer>
          @if (!blocking()) {
            <button type="button" class="secondary" [disabled]="busy()" (click)="refresh()">Refresh</button>
            <button type="button" class="secondary" [disabled]="busy() || !target() || !selectedEntry()" (click)="apply()">Apply stash</button>
          }
          <button type="submit" class="primary" [disabled]="busy() || !target()">Create stash</button>
        </footer>
      </form>
      <p class="muted" role="status">{{busy() || status()}}</p>
      @if (error()) { <dp-error-notice [error]="error()" /> }
    </dialog>
  `,
})
export class GitStashDialog implements OnInit {
  private readonly client = inject(CODEX_RUNS, { optional: true })?.stashes;
  readonly projectId = input.required<string>();
  readonly blocking = input<StashWorktree>();
  readonly closed = output<void>();
  readonly saved = output<void>();
  protected readonly data = signal<StashList | null>(null);
  protected readonly selectedPath = signal('');
  protected readonly selectedEntry = signal<StashEntry | null>(null);
  protected readonly inspection = signal<StashInspection | null>(null);
  protected readonly readStashFile = async (_source: string, path: string) => {
    const file = this.inspection()?.files.find(file => file.path === path);
    if (!file) throw new Error('File diff unavailable.');
    return { patch: file.patch };
  };
  protected readonly includeUntracked = signal(false);
  protected readonly description = signal('');
  protected readonly busy = signal('');
  protected readonly error = signal('');
  protected readonly status = signal('');

  ngOnInit(): void { if (!this.blocking()) void this.refresh(); }

  protected target(): StashWorktree | undefined {
    return this.blocking() ?? this.data()?.worktrees.find(tree => tree.path === this.selectedPath());
  }

  private async load(): Promise<void> {
    const list = await this.client!.list(this.projectId());
    const previous = this.target();
    this.data.set(list);
    if (!previous || !list.worktrees.some(tree => tree.path === previous.path && tree.branch === previous.branch && tree.head === previous.head))
      this.selectedPath.set('');
    if (!list.entries.some(entry => entry.hash === this.selectedEntry()?.hash)) {
      this.selectedEntry.set(null);
      this.inspection.set(null);
    }
  }

  protected refresh(): Promise<void> { return this.perform('Loading stashes…', () => this.load()); }

  protected async inspect(hash: string): Promise<void> {
    const entry = this.data()?.entries.find(stash => stash.hash === hash) ?? null;
    this.selectedEntry.set(entry);
    this.inspection.set(null);
    if (entry) await this.perform('Loading stashed changes…', async () => {
      this.inspection.set(await this.client!.inspect(this.projectId(), entry.hash));
    });
  }

  protected async save(): Promise<void> {
    const target = this.target();
    if (!target) return;
    await this.perform('Saving stash…', async () => {
      await this.client!.create(this.projectId(), target, this.includeUntracked(), this.description());
      if (this.blocking()) {
        this.saved.emit();
        return;
      }
      this.description.set('');
      this.includeUntracked.set(false);
      this.status.set('Stash saved.');
      await this.load();
    });
  }

  protected async apply(): Promise<void> {
    const entry = this.selectedEntry(), target = this.target();
    if (!entry || !target || this.blocking()) return;
    await this.perform('Applying stash…', async () => {
      await this.client!.apply(this.projectId(), target, entry.hash);
      this.status.set(`Stash applied to ${target.branch ?? target.path}. The stash was kept.`);
    });
  }

  private async perform(label: string, operation: () => Promise<void>): Promise<void> {
    if (!this.client || this.busy()) return;
    this.busy.set(label);
    this.error.set('');
    this.status.set('');
    try { await operation(); }
    catch (error) { this.error.set(message(error)); }
    finally { this.busy.set(''); }
  }
}

@Component({
  selector: 'dp-git-stashes',
  imports: [GitStashDialog],
  template: `
    @if (available) {
      <button type="button" class="secondary" (click)="open.set(true)">Stashes</button>
      @if (open()) { <dp-git-stash-dialog [projectId]="projectId()" (closed)="open.set(false)" /> }
    }
  `,
})
export class GitStashes {
  protected readonly available = !!inject(CODEX_RUNS, { optional: true })?.stashes;
  readonly projectId = input.required<string>();
  protected readonly open = signal(false);
}
