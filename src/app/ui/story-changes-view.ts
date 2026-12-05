import { Component, input, output } from '@angular/core';
import type { GitFileChange } from '../core/git-graph';
import { GitChangeBrowser } from './git-change-browser';
import { Icon } from './icon';

@Component({
  selector: 'dp-story-changes-view',
  imports: [GitChangeBrowser, Icon],
  template: `
    <section class="changes-view" aria-label="Changed files">
      <header class="changes-heading">
        <h2>Changed files</h2>
        <p class="muted">Browse the changes for this story.</p>
      </header>
      @let changes = files();
      @if (changes?.length && !failed()) {
        <dp-git-change-browser [files]="changes!" [sourceKey]="sourceKey()" [readDiff]="readDiff()" variant="panel" />
      } @else {
        <div class="changes-state">
          <dp-icon [name]="failed() ? 'refresh' : changes?.length === 0 ? 'check' : 'folder'" />
          <div class="changes-state-copy" role="status">
            @if (failed()) {
              <p><strong>Could not load changed files</strong></p>
              <p class="muted">Try loading this story’s file list again.</p>
            } @else if (changes === undefined) {
              <p><strong>Loading changed files…</strong></p>
            } @else if (changes === null) {
              <p><strong>Git comparison unavailable</strong></p>
              <p class="muted">This story does not have a Git comparison DevPilot can read.</p>
            } @else {
              <p><strong>No changed files</strong></p>
              <p class="muted">There are no file differences in this story’s Git comparison.</p>
            }
          </div>
          @if (failed()) { <button type="button" class="secondary" (click)="retry.emit()">Retry</button> }
        </div>
      }
    </section>
  `,
  styles: `
    :host { display: block; min-inline-size: 0; }
    .changes-view { max-inline-size: 100rem; margin-inline: auto; padding: 24px clamp(12px, 3%, 32px) 32px; }
    .changes-heading { margin-block-end: 20px; }
    .changes-heading h2 { margin: 0; font-size: 1.375rem; line-height: 1.25; }
    .changes-heading p { margin: 6px 0 0; font-size: 0.875rem; }
    .changes-state { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 12px; padding: 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--panel); }
    .changes-state > dp-icon { color: var(--muted); margin-block-start: 2px; }
    .changes-state-copy { flex: 1 1 13rem; min-inline-size: 0; }
    .changes-state-copy p { margin: 0; }
    .changes-state-copy p + p { margin-block-start: 4px; font-size: 0.875rem; }
  `,
})
export class StoryChangesView {
  readonly files = input.required<GitFileChange[] | null | undefined>();
  readonly failed = input(false);
  readonly sourceKey = input.required<string>();
  readonly readDiff = input.required<(source: string, path: string, signal: AbortSignal, full: boolean) => Promise<{ patch: string }>>();
  readonly retry = output<void>();
}
