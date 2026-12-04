import { Component, effect, inject, input, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { StoryDisclosure } from './story-disclosure';

@Component({
  selector: 'dp-story-changed-files',
  imports: [StoryDisclosure],
  template: `
    <details #disclosure class="story-notes-disclosure" dpStoryDisclosure="changed-files"
      (toggle)="expanded.set(disclosure.open)">
      <summary>Changed files @if (paths(); as files) { <span class="muted">{{files.length}}</span> }</summary>
      @if (expanded()) {
        @if (failed()) {
          <p role="status">Could not load changed files.</p>
          <button type="button" class="text-button" (click)="refresh()">Retry</button>
        } @else if (paths() === undefined) {
          <p class="muted" role="status">Loading changed files…</p>
        } @else if (paths(); as files) {
          @if (files.length) {
            <ul>
              @for (path of files; track path) { <li><code>{{path}}</code></li> }
            </ul>
          } @else { <p class="muted" role="status">No changed files.</p> }
        } @else { <p class="muted" role="status">No story-specific Git comparison is available.</p> }
      }
    </details>
  `,
  styles: `
    :host { display: block; min-inline-size: 0; }
    ul { padding-inline-start: 1.5rem; }
    li { overflow-wrap: anywhere; white-space: pre-wrap; }
  `,
})
export class StoryChangedFiles {
  readonly itemId = input<string>();
  readonly version = input<unknown>();
  readonly samplePaths = input<string[]>();
  protected readonly expanded = signal(false);
  protected readonly paths = signal<string[] | null | undefined>(undefined);
  protected readonly failed = signal(false);
  private readonly client = inject(CODEX_RUNS, { optional: true });
  private readonly reloads = signal(0);

  constructor() {
    effect(onCleanup => {
      const itemId = this.itemId(), sample = this.samplePaths();
      this.version();
      this.reloads();
      this.failed.set(false);
      this.paths.set(sample);
      if (!this.expanded() || sample) return;
      if (!itemId || !this.client?.storyChangedFiles) { this.paths.set(null); return; }

      const controller = new AbortController();
      onCleanup(() => controller.abort());
      this.client.storyChangedFiles(itemId, controller.signal).then(result => {
        if (controller.signal.aborted) return;
        if (result.paths !== null && !Array.isArray(result.paths)) this.failed.set(true);
        else this.paths.set(result.paths);
      }).catch(() => {
        if (!controller.signal.aborted) this.failed.set(true);
      });
    });
  }

  protected refresh(): void { this.reloads.update(count => count + 1); }
}
