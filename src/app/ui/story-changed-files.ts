import { Component, effect, inject, input, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import type { GitFileChange } from '../core/git-graph';
import { StoryChangesView } from './story-changes-view';

@Component({
  selector: 'dp-story-changed-files',
  imports: [StoryChangesView],
  template: `
    <dp-story-changes-view [files]="files()" [failed]="failed()" [sourceKey]="'story:' + itemId()"
      [readDiff]="readDiff" (retry)="refresh()" />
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
