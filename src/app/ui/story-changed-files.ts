import { Component, effect, inject, input, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import type { GitFileChange } from '../core/git-graph';
import { GitChangeBrowser } from './git-change-browser';

@Component({
  selector: 'dp-story-changed-files',
  imports: [GitChangeBrowser],
  template: `
    <section aria-label="Changed files">
      @if (failed()) {
        <p role="status">Could not load changed files.</p>
        <button type="button" class="text-button" (click)="refresh()">Retry</button>
      } @else if (files() === undefined) {
        <p class="muted" role="status">Loading changed files…</p>
      } @else if (files(); as changes) {
        @if (changes.length) {
          <dp-git-change-browser [files]="changes" [sourceKey]="'story:' + itemId()" [readDiff]="readDiff" />
        } @else { <p class="muted" role="status">No changed files.</p> }
      } @else { <p class="muted" role="status">No story-specific Git comparison is available.</p> }
    </section>
  `,
})
export class StoryChangedFiles {
  readonly itemId = input.required<string>();
  readonly version = input<string>();
  protected readonly files = signal<GitFileChange[] | null | undefined>(undefined);
  protected readonly failed = signal(false);
  private readonly client = inject(CODEX_RUNS, { optional: true });
  private readonly reloads = signal(0);

  protected readonly readDiff = (_source: string, path: string, signal: AbortSignal, full: boolean) =>
    this.client!.storyFileDiff!(this.itemId(), path, signal, full);

  constructor() {
    effect(onCleanup => {
      const itemId = this.itemId();
      this.version();
      this.reloads();
      this.failed.set(false);
      this.files.set(undefined);
      if (!this.client?.storyChangedFiles || !this.client.storyFileDiff) { this.files.set(null); return; }

      const controller = new AbortController();
      onCleanup(() => controller.abort());
      this.client.storyChangedFiles(itemId, controller.signal).then(result => {
        if (controller.signal.aborted) return;
        if (result.files !== null && !Array.isArray(result.files)) this.failed.set(true);
        else this.files.set(result.files);
      }).catch(() => {
        if (!controller.signal.aborted) this.failed.set(true);
      });
    });
  }

  protected refresh(): void { this.reloads.update(count => count + 1); }
}
