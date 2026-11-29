import { Component, computed, input } from '@angular/core';
import type { GitGraphCommit, GitGraphHistory } from '../core/git-graph';
import { BrandLoadingStatus } from './brand-loading-status';
import { ErrorNotice } from './error-notice';
import { Icon } from './icon';

const rowHeight = 34;
const middle = rowHeight / 2;
const laneWidth = 16;
const x = (lane: number) => (lane + 0.5) * laneWidth;

function layoutGraph(commits: GitGraphCommit[]) {
  let lanes: string[] = [];
  let width = laneWidth;
  const shortHashes = new Map(commits.map(commit => [commit.hash, commit.shortHash]));
  const rows = commits.map(commit => {
    const incoming = lanes;
    const existingLane = incoming.indexOf(commit.hash);
    const node = x(existingLane < 0 ? incoming.length : existingLane);

    // Each lane holds the next commit on that line. Reuse lanes when two
    // lines reach the same parent and keep following both parents at a merge.
    lanes = incoming.filter(hash => hash !== commit.hash);
    for (const [index, parent] of commit.parents.entries()) {
      if (lanes.includes(parent)) continue;
      if (index === 0 && existingLane >= 0) lanes.splice(existingLane, 0, parent);
      else lanes.push(parent);
    }
    width = Math.max(width, node + laneWidth / 2, lanes.length * laneWidth);
    const through = incoming.map((hash, lane) => {
      const start = x(lane);
      const upper = `M ${start} 0 V ${middle}`;
      return hash === commit.hash ? upper : `${upper} L ${x(lanes.indexOf(hash))} ${rowHeight}`;
    });
    const parents = commit.parents.map(hash => `M ${node} ${middle} L ${x(lanes.indexOf(hash))} ${rowHeight}`);
    const parentLabel = commit.parents.map(hash => shortHashes.get(hash) ?? hash.slice(0, 7)).join(', ');
    return { commit, node, paths: [...through, ...parents].join(' '), parentLabel };
  });
  return { rows, width };
}

@Component({
  selector: 'button[dpGitGraphToggle]',
  imports: [Icon],
  host: {
    class: 'secondary',
    type: 'button',
    '[attr.aria-expanded]': 'expanded()',
    '[attr.aria-controls]': 'controls()',
  },
  template: `Git Graph <dp-icon [name]="expanded() ? 'chevron-up' : 'chevron-down'" />`,
})
export class GitGraphToggle {
  readonly expanded = input.required<boolean>();
  readonly controls = input.required<string>();
}

export type GitGraphPanelState = GitGraphHistory | { state: 'loading' } | { state: 'error'; error: string };

@Component({
  selector: 'dp-git-graph',
  imports: [BrandLoadingStatus, ErrorNotice],
  template: `
    <section aria-label="Git Graph">
      @let result = history();
      @switch (result.state) {
        @case ('loading') {
          <dp-brand-loading-status phase="pending" size="compact" label="Loading Git history…" />
        }
        @case ('missing') {
          <p role="status">Set the project's local code folder in Settings, or restore the folder if it was moved.</p>
        }
        @case ('invalid') {
          <p role="status">The configured folder is not a valid Git checkout. Choose the repository root in Settings.</p>
        }
        @case ('empty') {
          <p role="status">There are no commits on the project branches yet.</p>
        }
        @case ('error') {
          <dp-error-notice [error]="result.error" />
        }
        @case ('ready') {
          @let graph = layout();
          <div class="history" role="group" tabindex="0" aria-label="Commit history">
            <ol role="list">
              @for (row of graph.rows; track row.commit.hash) {
                <li>
                  <svg aria-hidden="true" [attr.width]="graph.width" [attr.height]="rowHeight">
                    <path [attr.d]="row.paths" />
                    <circle [attr.cx]="row.node" [attr.cy]="middle" [attr.r]="row.commit.parents.length > 1 ? 4.5 : 3.5" />
                  </svg>
                  <code [attr.title]="row.commit.hash">{{ row.commit.shortHash }}</code>
                  <span>{{ row.commit.subject || '(No subject)' }}</span>
                  @for (label of row.commit.labels; track label.name) {
                    <span class="branch-label" [class.base-branch]="label.base">
                      {{ label.name }}
                      @if (label.base) { <span class="sr-only">(base branch)</span> }
                      @if (label.cardNumber !== null) { · #{{ label.cardNumber }} {{ label.title }} }
                    </span>
                  }
                  @if (row.parentLabel) {
                    <span class="sr-only">{{ row.commit.parents.length > 1 ? 'Merge parents' : 'Parent' }} {{ row.parentLabel }}</span>
                  }
                </li>
              }
            </ol>
          </div>
          @if (result.hasMore) { <p class="history-boundary">Showing 100 commits. Older history continues.</p> }
        }
      }
    </section>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    section { padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--panel); }
    p { margin: 0; color: var(--muted); }
    .history { max-height: min(50vh, 26rem); overflow: auto; }
    .history:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    ol { list-style: none; margin: 0; padding: 0; width: max-content; min-width: 100%; }
    li { display: flex; align-items: center; gap: 10px; white-space: nowrap; }
    code { color: var(--muted); }
    svg { display: block; flex: none; }
    path { fill: none; stroke: var(--muted); stroke-width: 1.5; }
    circle { fill: var(--accent); stroke: var(--panel); stroke-width: 1; }
    .branch-label {
      padding: 1px 7px;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 12px;
    }
    .base-branch { border-color: var(--accent); }
    .history-boundary { padding-top: 8px; font-size: 13px; }
  `,
})
export class GitGraph {
  readonly history = input.required<GitGraphPanelState>();
  protected readonly rowHeight = rowHeight;
  protected readonly middle = middle;
  protected readonly layout = computed(() => {
    const history = this.history();
    return layoutGraph(history.state === 'ready' ? history.commits : []);
  });
}
