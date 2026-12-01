import { DatePipe, formatDate, NgTemplateOutlet } from '@angular/common';
import { afterRenderEffect, Component, computed, effect, DestroyRef, ElementRef, inject, input, linkedSignal, LOCALE_ID, model, output, signal, viewChild } from '@angular/core';
import { copyTextToClipboard } from '../core/clipboard';
import {
  gitChangeTree, gitCommitClipboardText, gitHistorySearchIndex, gitHistorySearchTerm, gitHistorySearchWords, matchingGitCommitHashes, minimumGitHistorySearchLength,
  type GitReference, type GitLogFilters, type GitFileChange, type GitGraphCommit, type GitGraphHistory,
} from '../core/git-graph';
import { SettingsPreferences } from '../core/settings-preferences';
import { BrandLoadingStatus } from './brand-loading-status';
import { ErrorNotice } from './error-notice';
import { StorySearch } from './board-controls';
import { HistoryMatchText } from './history-match-text';
import { DiffMinimap } from './diff-minimap';
import { alignDiffLines, diffFoldKey, inlineEditsByLine, parseFileDiff, readDiffFolds, readFullFilePreference, readSideBySidePreference, saveDiffFolds, saveFullFilePreference, saveSideBySidePreference } from '../core/git-file-diff';
import { Icon } from './icon';

const rowHeight = 40;
const middle = rowHeight / 2;
const laneWidth = 16;
const dayMs = 24 * 60 * 60 * 1000;
const noSearchWords: readonly string[] = [];
const x = (lane: number) => (lane + 0.5) * laneWidth;

function layoutGraph(commits: GitGraphCommit[], filtered: boolean) {
  const visible = filtered ? new Set(commits.map(commit => commit.hash)) : null;
  let lanes: string[] = [];
  let width = laneWidth;
  const palette = ['#5e9fad', '#ac71ad', '#72a859', '#7b78bb', '#be935a', '#738fbf'];
  const lineByCommit = new Map<string, number>();
  let nextLine = 0;

  const rows = commits.map(commit => {
    const incoming = lanes;
    const parents = visible ? commit.parents.filter(parent => visible.has(parent)) : commit.parents;
    const line = lineByCommit.get(commit.hash) ?? nextLine++;
    lineByCommit.set(commit.hash, line);
    const existingLane = incoming.indexOf(commit.hash);
    const node = x(existingLane < 0 ? incoming.length : existingLane);

    // Each lane holds the next commit on that line. Reuse lanes where lines
    // reach the same parent and keep following all parents at a merge.
    lanes = incoming.filter(hash => hash !== commit.hash);
    for (const [index, parent] of parents.entries()) {
      if (!lineByCommit.has(parent)) lineByCommit.set(parent, index === 0 ? line : nextLine++);
      if (lanes.includes(parent)) continue;
      if (index === 0 && existingLane >= 0) lanes.splice(existingLane, 0, parent);
      else lanes.push(parent);
    }

    width = Math.max(width, node + laneWidth / 2, lanes.length * laneWidth);
    const segments = incoming.map((hash, lane) => {
      const start = x(lane);
      const upper = `M ${start} 0 V ${middle}`;
      const path = hash === commit.hash ? upper : `${upper} L ${x(lanes.indexOf(hash))} ${rowHeight}`;
      return { path, line: lineByCommit.get(hash)!, target: hash, outgoing: false };
    });
    for (const parent of parents) {
      segments.push({
        path: `M ${node} ${middle} L ${x(lanes.indexOf(parent))} ${rowHeight}`,
        line: lineByCommit.get(parent)!,
        target: parent, outgoing: true,
      });
    }
    return { commit, node, segments, color: palette[line % palette.length] };
  });
  return { rows, width, lineByCommit, palette };
}

function selectedGraphPath(graph: ReturnType<typeof layoutGraph>, hash: string) {
  const { rows, lineByCommit } = graph;
  type Segment = (typeof rows)[number]['segments'][number];
  const bold = new Set<Segment>();
  const nodes = new Set<string>();
  const commits = new Map(rows.map(({ commit }) => [commit.hash, commit]));
  const base = new Set<string>();
  let tip = rows.find(row => row.commit.labels.some(label => label.base))?.commit.hash;
  while (tip && !base.has(tip)) {
    base.add(tip);
    tip = commits.get(tip)?.parents[0];
  }

  // Follow first-parent ancestry up to the base. When the base tip is outside
  // the loaded page, the next shared lane is the visible junction.
  const line = lineByCommit.get(hash);
  const selectedOnBase = base.has(hash);
  const branch = new Set<string>([hash]);
  const edges = new Map<string, string>();
  let current = hash;
  while (true) {
    const parent = commits.get(current)?.parents[0];
    if (!parent || branch.has(parent)) break;
    edges.set(current, parent);
    if (!selectedOnBase && base.has(parent)) break;
    if (!base.size && lineByCommit.get(parent) !== line) break;
    branch.add(parent);
    current = parent;
  }

  // Extend toward newer commits and include the merge edge into the base.
  current = hash;
  for (let i = rows.findIndex(row => row.commit.hash === hash) - 1; i >= 0; i--) {
    const child = rows[i].commit;
    if (!child.parents.includes(current)) continue;
    const onBase = base.has(child.hash);
    const mergeJunction = !selectedOnBase && (onBase || (!base.size && child.parents[0] !== current));
    if (selectedOnBase && !onBase) continue;
    if (!mergeJunction && (child.parents[0] !== current || (!onBase && lineByCommit.get(child.hash) !== line))) continue;
    edges.set(child.hash, current);
    current = child.hash;
    if (mergeJunction) break;
  }

  // A single edge can span many rows and share a lane with other edges.
  // Start bolding at its source, and end exactly at the target node.
  const active = new Set<string>();
  for (const row of rows) {
    const parent = edges.get(row.commit.hash);
    for (const segment of row.segments) {
      if (segment.outgoing ? segment.target === parent : active.has(segment.target)) bold.add(segment);
    }
    if (active.delete(row.commit.hash)) nodes.add(row.commit.hash);
    if (parent && row.segments.some(segment => segment.outgoing && segment.target === parent)) {
      nodes.add(row.commit.hash);
      active.add(parent);
    }
  }
  return { segments: bold, nodes };
}

interface RefFolder { name: string; folders: RefFolder[]; refs: GitReference[] }

function referenceTree(refs: GitReference[], query: string): RefFolder {
  const root: RefFolder = { name: '', folders: [], refs: [] };
  for (const ref of refs) {
    if (!ref.name.toLowerCase().includes(query.trim().toLowerCase())) continue;
    let folder = root;
    for (const name of ref.name.split('/').slice(0, -1)) {
      let child = folder.folders.find(entry => entry.name === name);
      if (!child) {
        child = { name, folders: [], refs: [] };
        folder.folders.push(child);
      }
      folder = child;
    }
    folder.refs.push(ref);
  }
  return root;
}

export type GitGraphPanelState = GitGraphHistory | { state: 'loading' } | { state: 'error'; error: string };

@Component({
  selector: 'dp-git-graph',
  imports: [BrandLoadingStatus, DatePipe, NgTemplateOutlet, ErrorNotice, Icon, StorySearch, HistoryMatchText, DiffMinimap],
  template: `
    <section aria-label="Local Git history">
      @let result = history();
      <header>
        <div class="history-actions">
          <span class="match-status" role="status">
            @if (result.state === 'ready' && query().trim()) {
              @if (!searchTerm()) {
                Type at least {{ minimumSearchLength }} characters
              } @else if (matches().length) {
                {{ matchIndex() + 1 }} of {{ matches().length }} {{ matches().length === 1 ? 'match' : 'matches' }}
              } @else {
                No matches in loaded commits
              }
            }
          </span>
          @if (matches().length > 1) {
            <button type="button" class="icon-button" aria-label="Previous match" title="Previous match" [disabled]="loadingMore()"
              (click)="moveMatch(-1)"><dp-icon name="chevron-up" /></button>
            <button type="button" class="icon-button" aria-label="Next match" title="Next match" [disabled]="loadingMore()"
              (click)="moveMatch(1)"><dp-icon name="chevron-down" /></button>
          }
          <button type="button" class="secondary refresh" [attr.aria-disabled]="result.state === 'loading' || loadingMore()"
            (click)="requestRefresh()"><dp-icon name="refresh" /> Refresh</button>
        </div>
      </header>
      <ng-template #historyLoader>
        <dp-brand-loading-status class="centered-loading" phase="pending" size="compact" label="Loading Git history" [showDots]="true" />
      </ng-template>
      @switch (result.state) {
        @case ('loading') {
            <div class="history-loading"><ng-container *ngTemplateOutlet="historyLoader" /></div>
        }
        @case ('missing') {
          <p class="state" role="status">Set the project’s local code folder in Settings, or restore the folder if it was moved.</p>
        }
        @case ('invalid') {
          <p class="state" role="status">The configured folder is not a valid Git checkout. Choose the repository root in Settings.</p>
        }
        @case ('empty') {
          <p class="state" role="status">There are no commits on the project branches yet.</p>
        }
        @case ('error') {
          <dp-error-notice [error]="result.error" />
          @if (filters().ref || filters().since || filters().path || filters().author) {
            <button class="secondary" (click)="filtersChange.emit({})">Clear filters</button>
          }
        }
        @case ('ready') {
          @let graph = layout();
          @let path = selectedPath();
          <ng-template #columnHeadings>
              <div class="history-row history-headings table-headings">
                <span class="graph-heading">Graph</span>
                <div class="commit-columns">
                  <span class="date-heading">Date / Time</span>
                  <span class="subject">Commit</span>
                  <span class="hash">Hash</span>
                </div>
                <span class="refs-heading">Branch / Card</span><span class="author-heading">Author</span>
              </div>
          </ng-template>
          <div [style.--graph-width.px]="graph.width" class="log-workspace workspace-history" [class.browsing]="branchesOpen()" [class.loading]="loadingMore()">
            <div #headingViewport class="heading-viewport"><div class="history-table"><ng-container *ngTemplateOutlet="columnHeadings" /></div></div>
            <button type="button" class="panel-rail branch-rail" [attr.aria-expanded]="branchesOpen()" (click)="branchesOpen.set(!branchesOpen())">
              <dp-icon [name]="branchesOpen() ? 'lane-collapse' : 'lane-expand'" />
              <span [class.sr-only]="branchesOpen()">Branches</span>
            </button>
          @if (branchesOpen()) {
          <h3 class="panel-heading branches-heading table-headings">Branches</h3>
          <aside class="branches" aria-label="Branches and tags">
            <label dpStorySearch label="Search branches and tags" placeholder="Branch or tag" [query]="branchQuery()"
              (queryChange)="branchQuery.set($event)"></label>
            <button class="tree-button" [disabled]="loadingMore()" [class.active]="!filters().ref" (click)="setFilter('ref', '')">All references</button>
            @if (result.currentBranch; as branch) {
              <button class="tree-button" [disabled]="loadingMore()" (click)="setFilter('ref', 'branch/' + branch)">HEAD ({{ branch }})</button>
            }
            @for (group of refGroups(); track group.title) {
              <details open><summary>{{ group.title }}</summary>
                <ng-container *ngTemplateOutlet="tree; context: { $implicit: group.root }" />
              </details>
            }
            <ng-template #tree let-folder>
              @for (ref of folder.refs; track ref.name) {
                <button class="tree-button" [disabled]="loadingMore()" [title]="ref.name" [class.active]="filters().ref === ref.kind + '/' + ref.name"
                  (click)="setFilter('ref', ref.kind + '/' + ref.name)">{{ ref.name.split('/').at(-1) }}</button>
              }
              @for (child of folder.folders; track child.name) {
                <details open><summary><dp-icon name="folder" /> {{ child.name }}</summary>
                  <ng-container *ngTemplateOutlet="tree; context: { $implicit: child }" />
                </details>
              }
            </ng-template>
          </aside>
          }
          <div class="log-center">
          @if (loadingMore()) {
            <div class="history-loading-overlay"><ng-container *ngTemplateOutlet="historyLoader" /></div>
          }
          <div #historyScroll (scroll)="alignHeading(historyScroll.scrollLeft)" (keydown)="navigateRows($event)" class="history-scroll" role="region" aria-label="Commit graph and list" [attr.aria-busy]="loadingMore()" tabindex="0">
            @if (!result.commits.length) { <p class="state">No commits match these filters.</p> }
            <div class="history-table" [attr.inert]="loadingMore() ? '' : null">
              <ol role="list">
                @for (row of graph.rows; track row.commit.hash) {
                  @let words = highlightWords(row.commit.hash);
                  @let selected = selectedCommit() === row.commit.hash;
                  @let timestamp = row.commit.committedAt;
                  @let formats = timestampFormats(timestamp);
                  @let fullTimestamp = timestamp | date:formats.dateTimeSeconds;
                  <li class="history-row" [class.selected]="selected" [attr.data-commit]="row.commit.hash"
                    [class.parent-preview]="previewParent() === row.commit.hash"
                    [class.search-match]="matchSet().has(row.commit.hash)" [class.current-match]="currentMatch() === row.commit.hash"
                    (click)="selectCommit(selected ? null : row.commit.hash); commitButton.focus({ preventScroll: true })">
                    <svg class="graph" aria-hidden="true" focusable="false" preserveAspectRatio="none"
                      [attr.viewBox]="'0 0 ' + graph.width + ' ' + rowHeight">
                      @for (segment of row.segments; track $index) {
                        <path [attr.d]="segment.path" [style.stroke]="graph.palette[segment.line % graph.palette.length]"
                          [class.selected-line]="path && path.segments.has(segment)" vector-effect="non-scaling-stroke" />
                      }
                    </svg>
                    <button #commitButton type="button" class="commit commit-columns" [attr.aria-pressed]="selected"
                      (blur)="commitButton.classList.remove('arrow-focus')">
                      <span class="node" [style.color]="row.color" [class.head]="row.commit.hash === headHash()"
                        [class.on-path]="!selected && path && path.nodes.has(row.commit.hash)"
                        [style.--node-x.px]="row.node" aria-hidden="true"></span>
                      @if (timestamp) {
                        <time [attr.datetime]="timestamp" [attr.title]="fullTimestamp">
                            <span aria-hidden="true"><dp-history-match-text [text]="timestamp | date:(isRecent(timestamp) ? formats.time : formats.date)" [words]="words" /></span>
                          <span class="sr-only">{{ fullTimestamp }}</span>
                        </time>
                      }
                      <span class="subject" [title]="row.commit.subject"><dp-history-match-text [text]="row.commit.subject || '(No subject)'" [words]="words" /></span>
                      <code class="hash" [attr.title]="row.commit.hash"><dp-history-match-text [text]="row.commit.shortHash" [words]="words" /></code>
                    </button>
                    @if (row.commit.labels.length) {
                      <div class="refs">
                        @for (label of row.commit.labels; track (label.kind || 'branch') + '/' + label.name) {
                          @let card = label.cardNumber;
                          @let idOnly = row.commit.labels.length > 1 && card !== null;
                          @let tooltip = idOnly && label.title ? label.title + ' · ' + label.name : label.name;
                          @if (card !== null && cardNumbers().has(card)) {
                            <button type="button" class="ref card-ref" [attr.title]="tooltip"
                              (click)="$event.stopPropagation(); selectCommit(row.commit.hash); openCard.emit(card)">
                              <span class="sr-only">Open story </span><span class="card-number"><dp-history-match-text [text]="'#' + card" [words]="words" /></span>
                              @if (label.title && !idOnly) { <span class="card-title"><dp-history-match-text [text]="label.title" [words]="words" /></span> }
                            </button>
                          } @else {
                            <span class="ref" [class.base-ref]="label.base" [attr.title]="tooltip">
                              @if (card !== null) {
                                <span class="card-number"><dp-history-match-text [text]="'#' + card" [words]="words" /></span>
                              }
                              @if (!idOnly) { <span class="card-title"><dp-history-match-text [text]="(label.kind === 'tag' ? 'Tag · ' : '') + (label.title || label.name)" [words]="words" /></span> }
                            </span>
                          }
                        }
                      </div>
                    }
                    <span class="author" [title]="row.commit.author || ''"><dp-history-match-text [text]="row.commit.author" [words]="words" /></span>
                    <button type="button" class="icon-button row-copy" title="Copy commit row"
                      [attr.aria-label]="'Copy commit row ' + row.commit.shortHash"
                      (click)="$event.stopPropagation(); selectCommit(row.commit.hash); copyCommit(row.commit)">
                      <dp-icon name="copy" />
                    </button>
                  </li>
                }
              </ol>
            </div>
          </div>
          @if (moreError(); as error) { <dp-error-notice [error]="error" context="Could not reload history." /> }
          </div>
          @if (selection()) {
          <h3 class="panel-heading inspector-heading table-headings">Commit details</h3>
          <aside class="inspector" aria-label="Commit inspector">
            <div class="changes">
              <h3 class="sr-only">Changed files</h3>

                @if (fileMessage() === null) { <p role="status">Loading files<span class="loading-dots" aria-hidden="true">…</span></p> }
                @else if (fileMessage()) { <p role="status">{{ fileMessage() }}</p> }
                @if (files().length) {
                  <ng-container *ngTemplateOutlet="changeFolder; context: { $implicit: changedTree(), root: true }" />
                }
                <ng-template #changeFolder let-folder let-root="root">
                  <details class="change-folder" open>
                    <summary><dp-icon name="folder" /> <dp-history-match-text [text]="folder.name" [words]="root ? [] : inspectorWords()" />
                      <small>{{ folder.count }} {{ folder.count === 1 ? 'file' : 'files' }}</small>
                    </summary>
                    @for (child of folder.folders.values(); track child.name) {
                      <ng-container *ngTemplateOutlet="changeFolder; context: { $implicit: child, root: false }" />
                    }
                    @for (file of folder.files; track file.path) {
                      @let letter = file.status.charAt(0);
                      @let meaning = fileStatusNames[letter] ?? 'Unknown status';
                      <button type="button" class="file" [disabled]="loadingMore()" [title]="file.path"
                        [attr.aria-label]="'View diff for ' + file.path" (click)="openFileDiff(file.path, diffPanel)">
                        <code [attr.data-status]="letter" [title]="meaning"><span aria-hidden="true">{{ fileStatusSymbols[letter] ?? letter }}</span><span class="sr-only">{{ meaning }}</span></code>
                        @let label = fileTreeLabel(file.name, file.path);
                        @let dot = file.name.lastIndexOf('.');
                        @let split = dot > 0 && dot < file.name.length - 1 ? label.length - file.name.length + dot : label.length;
                        <span class="file-name" [title]="file.path">
                          <dp-history-match-text class="file-stem" [text]="label" [words]="inspectorWords()" [end]="split" />
                          @if (split < label.length) {
                            <dp-history-match-text class="file-extension" [text]="label" [words]="inspectorWords()" [start]="split" />
                          }
                        </span>
                      </button>
                    }
                  </details>
                </ng-template>

            </div>
            <div class="details">
              <h3 class="sr-only">Commit details</h3>
              @if (selection(); as commit) {

                <strong><dp-history-match-text [text]="commit.subject" [words]="inspectorWords()" /></strong>
                @if (commit.body) { <p class="body"><dp-history-match-text [text]="commit.body" [words]="inspectorWords()" /></p> }
                @let displayedTime = commit.committedAt | date:timestampFormats(commit.committedAt).dateTimeSeconds;
                <p><dp-history-match-text [text]="commit.author" [words]="inspectorWords()" /> · <dp-history-match-text [text]="displayedTime" [words]="inspectorWords()" /></p>
                @if (showIsoTimestamp(commit.committedAt, displayedTime)) { <p><dp-history-match-text [text]="commit.committedAt" [words]="inspectorWords()" /></p> }
                <code><dp-history-match-text [text]="commit.hash" [words]="inspectorWords()" /></code>
                @if (commit.parents.length) {
                  <p>Parents</p>
                  <div class="parent-list">
                  @for (parent of commit.parents; track parent) {
                    @if (parentColors().get(parent); as color) {
                      <button type="button" class="parent-hash" [style.color]="color" [disabled]="loadingMore()"
                        (mouseenter)="previewParent.set(parent)" (mouseleave)="previewParent.set(null)"
                        [attr.aria-label]="'Jump to parent commit ' + parent" (click)="jumpToParent(parent)">{{ parent }}</button>
                    } @else {
                      <code title="Parent commit is outside the loaded history">{{ parent }}</code>
                    }
                  }
                  </div>
                }
                @for (label of commit.labels; track (label.kind || 'branch') + '/' + label.name) {
                  @let card = label.cardNumber;
                  <p>
                    @if (card !== null) {
                      @if (cardNumbers().has(card)) {
                        <button type="button" class="dp-card-reference" [attr.aria-label]="'Open story #' + card"
                          (click)="openCard.emit(card)"><dp-history-match-text [text]="'#' + card" [words]="inspectorWords()" /></button>
                      } @else {
                        <dp-history-match-text [text]="'#' + card" [words]="inspectorWords()" />
                      }
                      @if (label.title) { <dp-history-match-text [text]="label.title" [words]="inspectorWords()" /> }
                      ·
                    }
                    <dp-history-match-text [text]="label.name" [words]="inspectorWords()" />
                  </p>
                }
              }

            </div>
          </aside>
          }
            <button type="button" class="panel-rail details-rail" [disabled]="!selection()" [attr.aria-expanded]="!!selection()" (click)="selectCommit(null)">
              <dp-icon [name]="selection() ? 'lane-expand' : 'lane-collapse'" />
              <span [class.sr-only]="!!selection()">Commit details</span>
            </button>
          </div>
        }
      }
      <dialog #diffPanel class="file-diff" [class.split-diff]="sideBySide()" aria-labelledby="history-diff-title"
        (keydown.arrowleft)="navigateDiffFile($event, -1, diffPanel)" (keydown.arrowright)="navigateDiffFile($event, 1, diffPanel)"
        (keydown.arrowup)="jumpToChange(-1, $event)" (keydown.arrowdown)="jumpToChange(1, $event)"
        (keydown.escape)="$event.stopPropagation()" (close)="clearFileDiff()">
        <header>
          <h2 id="history-diff-title">{{ diffFile() }}</h2>
          <button type="button" class="secondary" autofocus (click)="diffPanel.close()">Close</button>
        </header>
        <div class="diff-toolbar">
          <button type="button" class="icon-button" aria-label="Previous change" aria-keyshortcuts="ArrowUp" title="Previous change (↑)"
            [disabled]="activeChange() <= 0" (click)="jumpToChange(-1)"><dp-icon name="arrow-up" /></button>
          <span class="diff-counter" role="status" title="Current change / total changes"><span class="sr-only">Change </span>{{ activeChange() + 1 }}/{{ changeSections().length }}</span>
          <button type="button" class="icon-button" aria-label="Next change" aria-keyshortcuts="ArrowDown" title="Next change (↓)"
            [disabled]="activeChange() + 1 >= changeSections().length" (click)="jumpToChange(1)"><dp-icon name="arrow-down" /></button>
          @let index = diffFileIndex();
          <button type="button" class="icon-button" aria-label="Previous changed file" aria-keyshortcuts="ArrowLeft" title="Previous changed file (←)"
            [disabled]="index <= 0" (click)="moveDiffFile(-1)"><dp-icon name="arrow-left" /></button>
          <span class="diff-counter" role="status">{{ index + 1 }}/{{ diffPaths().length }}</span>
          <button type="button" class="icon-button" aria-label="Next changed file" aria-keyshortcuts="ArrowRight" title="Next changed file (→)"
            [disabled]="index < 0 || index + 1 >= diffPaths().length" (click)="moveDiffFile(1)"><dp-icon name="arrow" /></button>
        @if (diffSections().length || fullFile()) {
          @let foldLabel = fullFile() ? 'Show changed sections' : 'Show entire file';
          <button type="button" class="icon-button" [attr.aria-label]="foldLabel" [title]="foldLabel" (click)="toggleFileContext()">
            <dp-icon [name]="fullFile() ? 'collapse-all' : 'expand-all'" />
          </button>
        }
          <div class="diff-layout" role="group" aria-label="Diff layout">
            <button type="button" aria-label="Side by side" title="Side by side" [attr.aria-pressed]="sideBySide()" (click)="setSideBySide(true)"><dp-icon name="diff-split" /></button>
            <button type="button" aria-label="Unified" title="Unified" [attr.aria-pressed]="!sideBySide()" (click)="setSideBySide(false)"><dp-icon name="diff-unified" /></button>
          </div>
        </div>
        @if (diffLoading()) {
          <p role="status">Loading diff<span class="loading-dots" aria-hidden="true">...</span></p>
        } @else if (diffStatus()) { <p role="status">{{ diffStatus() }}</p> }
        @else {
          <div class="diff-body">
          @if (sideBySide() && diffSections().length) { <dp-diff-minimap [pane]="diffScroll" side="left" /> }
          <div #diffScroll class="diff-scroll" tabindex="0" role="region" aria-label="File diff">
            @if (sideBySide() && diffSections().length) {
              <div class="split-headings"><span>Before {{ selection()?.parents?.[0]?.slice(0, 7) }}</span><span>After {{ selection()?.shortHash }}</span></div>
            }
            @for (section of diffSections(); track $index; let index = $index) {
              <button type="button" class="diff-section" [attr.aria-expanded]="!collapsedSections().has(index)" (click)="toggleSection(index)">
                <dp-icon [name]="collapsedSections().has(index) ? 'lane-expand' : 'chevron-down'" />
                {{ section.title }} <code>{{ section.range }}</code>
              </button>
              @if (!collapsedSections().has(index)) {
                @if (sideBySide()) {
                  @for (row of splitSections()[index]; track $index) {
                    <div class="split-row" [attr.data-gap-start]="row.gapStart" [attr.data-change-start]="row.changeStart" [class.current-change]="row.changeStart === activeChange()">
                      <div class="diff-line split-left" [attr.data-change]="row.left?.kind">
                        <span class="line-number">{{ row.left?.before }}</span><code>@if (row.inline; as edits) {@for (run of edits.before; track $index) {<span [class.inline-edit]="run.changed">{{ run.text }}</span>}} @else {{{ row.left?.text }}}</code>
                      </div>
                      <div class="diff-line split-right" [attr.data-change]="row.right?.kind">
                        <span class="line-number">{{ row.right?.after }}</span><code>@if (row.inline; as edits) {@for (run of edits.after; track $index) {<span [class.inline-edit]="run.changed">{{ run.text }}</span>}} @else {{{ row.right?.text }}}</code>
                      </div>
                    </div>
                  }
                } @else {
                <div class="diff-lines">
                  @for (line of section.lines; track $index) {
                    <div class="diff-line" [attr.data-change]="line.kind" [attr.data-change-start]="line.changeStart"
                      [class.current-change]="line.changeStart === activeChange()">
                      <span class="line-number" title="Before">{{ line.before }}</span>
                      <span class="line-number" title="After">{{ line.after }}</span>
                      @if (line.kind) {<span class="sr-only">{{ line.kind }}: </span>}
                      <code>@if (unifiedEdits()[index].get(line); as runs) {@for (run of runs; track $index) {<span [class.inline-edit]="run.changed">{{ run.text }}</span>}} @else {{{ line.text }}}</code>
                    </div>
                  }
                </div>
                }
              }
            } @empty { <pre>{{ diffPatch() }}</pre> }
          </div>
          @if (diffSections().length) { <dp-diff-minimap [pane]="diffScroll" [side]="sideBySide() ? 'right' : 'unified'" /> }
          </div>
        }
      </dialog>
    </section>
  `,
  styleUrl: './git-log.css',
})
export class GitGraph {
  protected readonly fileStatusSymbols: Readonly<Partial<Record<string, string>>> = { A: '+', D: '-', M: '~' };
  protected readonly fileStatusNames: Readonly<Partial<Record<string, string>>> = {
    A: 'Added', C: 'Copied', D: 'Deleted', M: 'Modified', R: 'Renamed',
    T: 'File type changed', U: 'Unmerged', X: 'Unknown status', B: 'Broken pairing',
  };
  protected readonly timestampFormats = inject(SettingsPreferences).timestampFormats;
  readonly history = input.required<GitGraphPanelState>();
  readonly cardNumbers = input<ReadonlySet<number>>(new Set());
  readonly loadingMore = input(false);
  readonly moreError = input('');
  readonly refresh = output<void>();
  readonly openCard = output<number>();
  readonly copyFeedback = output<string>();
  private readonly destroyRef = inject(DestroyRef);
  protected readonly rowHeight = rowHeight;
  protected readonly selectedCommit = signal<string | null>(null);
  protected readonly previewParent = linkedSignal({
    source: () => [this.selection(), this.loadingMore()],
    computation: (): string | null => null,
  });
  protected readonly selectedPath = computed(() => {
    const hash = this.selectedCommit();
    return hash ? selectedGraphPath(this.layout(), hash) : undefined;
  });
  readonly filters = input<GitLogFilters>({});
  readonly filtersChange = output<GitLogFilters>();
  readonly readChanges = input<(hash: string, signal: AbortSignal) => Promise<{ files: GitFileChange[] }>>();
  readonly readDiff = input.required<(hash: string, path: string, signal: AbortSignal, full: boolean) => Promise<{ patch: string }>>();
  protected readonly diffFile = signal('');
  protected readonly fullFile = signal(readFullFilePreference());
  private readonly compactPatch = signal<string | null>(null);
  private readonly fullPatch = signal<string | null>(null);
  protected readonly diffPatch = computed(() => (this.fullFile() ? this.fullPatch() : this.compactPatch()) ?? '');
  protected readonly diffSections = computed(() => parseFileDiff(this.diffPatch()));
  protected readonly sideBySide = signal(readSideBySidePreference());
  protected setSideBySide(split: boolean): void {
    this.sideBySide.set(split);
    saveSideBySidePreference(split);
  }
  protected readonly splitSections = computed(() => this.diffSections().map(section => alignDiffLines(section.lines)));
  protected readonly unifiedEdits = computed(() => this.splitSections().map(inlineEditsByLine));
  protected readonly changeSections = computed(() => this.diffSections().flatMap((section, index) =>
    section.lines.filter(line => line.changeStart !== undefined).map(() => index)));
  protected readonly activeChange = signal(-1);
  private readonly diffScroll = viewChild<ElementRef<HTMLElement>>('diffScroll');

  protected jumpToChange(step: -1 | 1, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const next = this.activeChange() + step;
    const section = this.changeSections()[next];
    if (section === undefined) return;
    if (this.collapsedSections().has(section)) this.toggleSection(section);
    this.activeChange.set(next);
  }
  protected readonly collapsedSections = signal(new Set<number>());
  private readonly foldKey = computed(() => diffFoldKey(this.selectedCommit() ?? '', this.diffFile(), this.fullFile()));

  protected toggleSection(index: number): void {
    const collapsed = new Set(this.collapsedSections());
    if (collapsed.has(index)) collapsed.delete(index);
    else collapsed.add(index);
    this.collapsedSections.set(collapsed);
    saveDiffFolds(this.foldKey(), collapsed);
  }

  protected toggleFileContext(): void {
    this.activeChange.set(-1);
    this.diffRequest?.abort();
    this.diffLoading.set(false);
    this.fullFile.update(full => !full);
    saveFullFilePreference(this.fullFile());
    this.collapsedSections.set(readDiffFolds(this.foldKey()));
    this.diffStatus.set('');
    if ((this.fullFile() ? this.fullPatch() : this.compactPatch()) === null) void this.loadFileDiff();
    else if (this.changeSections().length) this.activeChange.set(0);
  }
  protected readonly diffStatus = signal('');
  protected readonly diffLoading = signal(false);
  private diffRequest?: AbortController;

  protected async openFileDiff(path: string, dialog: HTMLDialogElement): Promise<void> {
    const commit = this.selection();
    if (!commit || this.loadingMore()) return;
    this.clearFileDiff();
    this.diffFile.set(path);
    this.collapsedSections.set(readDiffFolds(this.foldKey()));
    dialog.showModal();
    await this.loadFileDiff();
  }

  private async loadFileDiff(): Promise<void> {
    const commit = this.selection();
    if (!commit) return;
    const full = this.fullFile();
    const request = this.diffRequest = new AbortController();
    this.diffStatus.set('');
    this.diffLoading.set(true);
    try {
      const { patch } = await this.readDiff()(commit.hash, this.diffFile(), request.signal, full);
      if (request.signal.aborted) return;
      if (typeof patch !== 'string') throw new Error('File diff unavailable.');
      (full ? this.fullPatch : this.compactPatch).set(patch);
      if (this.changeSections().length) this.activeChange.set(0);
      this.diffStatus.set(patch ? '' : 'No changes for this file.');
    } catch {
      if (!request.signal.aborted) this.diffStatus.set('Could not load the file diff.');
    } finally {
      if (!request.signal.aborted) this.diffLoading.set(false);
    }
  }

  protected clearFileDiff(): void {
    this.diffLoading.set(false);
    this.activeChange.set(-1);
    this.diffRequest?.abort();
    this.diffRequest = undefined;
    this.compactPatch.set(null);
    this.fullPatch.set(null);
    this.collapsedSections.set(new Set());
  }
  protected readonly files = signal<GitFileChange[]>([]);
  readonly projectName = input('Repository');
  protected readonly changedTree = computed(() => gitChangeTree(this.files(), this.projectName()));
  protected readonly diffPaths = computed(() => {
    const paths: string[] = [];
    const visit = (folder: ReturnType<typeof gitChangeTree>) => {
      for (const child of folder.folders.values()) visit(child);
      for (const file of folder.files) paths.push(file.path);
    };
    visit(this.changedTree());
    return paths;
  });
  protected readonly diffFileIndex = computed(() => this.diffPaths().indexOf(this.diffFile()));

  protected navigateDiffFile(event: Event, step: -1 | 1, dialog: HTMLDialogElement): void {
    if (event.defaultPrevented || !dialog.open) return;
    event.preventDefault();
    event.stopPropagation();
    if (!this.diffPaths()[this.diffFileIndex() + step]) return;
    // Keep keyboard focus in the dialog while the old file's content is replaced.
    dialog.focus({ preventScroll: true });
    this.moveDiffFile(step);
  }

  protected moveDiffFile(step: -1 | 1): void {
    const index = this.diffFileIndex();
    const path = this.diffPaths()[index + step];
    if (index < 0 || !path) return;
    this.clearFileDiff();
    this.diffFile.set(path);
    this.collapsedSections.set(readDiffFolds(this.foldKey()));
    void this.loadFileDiff();
  }
  protected fileTreeLabel(name: string, path: string): string {
    return this.inspectorWords().some(word => word.includes('/') && path.toLowerCase().includes(word)) ? path : name;
  }
  protected readonly fileMessage = signal<string | null>('');
  readonly branchesOpen = model(false);
  protected readonly branchQuery = signal('');
  protected readonly references = computed(() => {
    const history = this.history();
    if (history.state !== 'ready') return [];
    return history.references ?? history.commits.flatMap(commit => commit.labels.map(label =>
      ({ name: label.name, kind: 'branch' as const, hash: commit.hash })));
  });
  protected readonly refGroups = computed(() => (['branch', 'tag'] as const).map(kind => ({
    title: kind === 'tag' ? 'Tags' : 'Local',
    root: referenceTree(this.references().filter(ref => ref.kind === kind), this.branchQuery()),
  })));
  protected readonly headHash = computed(() => {
    const history = this.history();
    return history.state === 'ready'
      ? this.references().find(ref => ref.kind === 'branch' && ref.name === history.currentBranch)?.hash
      : undefined;
  });
  protected readonly selection = computed(() => {
    const history = this.history();
    return history.state === 'ready' ? history.commits.find(commit => commit.hash === this.selectedCommit()) : undefined;
  });
  private readonly selectedHash = computed(() => this.selection()?.hash);
  protected readonly parentColors = computed(() => {
    const colors = new Map<string, string>();
    const rows = this.layout().rows;
    for (const hash of this.selection()?.parents ?? []) {
      const parent = rows.find(row => row.commit.hash === hash);
      if (parent) colors.set(hash, parent.color);
    }
    return colors;
  });
  protected setFilter(key: keyof GitLogFilters, value: string): void {
    if ((this.filters()[key] || '') === value) return;
    const filters = { ...this.filters() };
    if (value) filters[key] = value;
    else delete filters[key];
    this.filtersChange.emit(filters);
  }
  readonly query = input('');
  protected readonly minimumSearchLength = minimumGitHistorySearchLength;
  protected readonly searchTerm = computed(() => gitHistorySearchTerm(this.query()));
  private readonly searchWords = computed(() => gitHistorySearchWords(this.query()));
  protected highlightWords(hash: string): readonly string[] {
    return this.matchSet().has(hash) ? this.searchWords() : noSearchWords;
  }
  protected readonly inspectorWords = computed(() => this.highlightWords(this.selectedCommit() ?? ''));
  protected showIsoTimestamp(iso: string, displayed: string | null): boolean {
    return this.inspectorWords().some(word => iso.toLowerCase().includes(word) && !displayed?.toLowerCase().includes(word));
  }
  private readonly locale = inject(LOCALE_ID);
  private readonly searchIndex = computed(() => {
    const history = this.history();
    if (history.state !== 'ready') return [];
    return gitHistorySearchIndex(history.commits, timestamp => {
      const formats = this.timestampFormats(timestamp);
      return formatDate(timestamp, formats.dateTimeSeconds, this.locale) + '\n'
        + formatDate(timestamp, formats.date + ' ' + formats.time, this.locale);
    });
  });
  protected readonly matches = computed(() => this.searchTerm() ? matchingGitCommitHashes(this.searchIndex(), this.searchTerm()) : []);
  protected readonly matchSet = computed(() => new Set(this.matches()));
  protected readonly currentMatch = linkedSignal<{ term: string; matches: string[] }, string | null>({
    source: () => ({ term: this.searchTerm(), matches: this.matches() }),
    computation: ({ term, matches }, previous) =>
      previous?.value && previous.source.term === term && matches.includes(previous.value)
        ? previous.value : matches[0] ?? null,
  });
  protected readonly matchIndex = computed(() => this.matches().findIndex(hash => hash === this.currentMatch()));
  private readonly headingViewport = viewChild<ElementRef<HTMLElement>>('headingViewport');
  protected alignHeading(left: number): void {
    const heading = this.headingViewport()?.nativeElement;
    if (heading && heading.scrollLeft !== left) heading.scrollLeft = left;
  }
  private readonly historyScroll = viewChild<ElementRef<HTMLElement>>('historyScroll');
  protected readonly layout = computed(() => {
    const history = this.history();
    const { author, since, path } = this.filters();
    return layoutGraph(history.state === 'ready' ? history.commits : [], Boolean(author || since || path));
  });

  constructor() {
    afterRenderEffect(() => {
      const pane = this.diffScroll()?.nativeElement;
      this.sideBySide();
      const index = this.activeChange();
      if (!pane || index < 0) return;
      const row = pane.querySelector<HTMLElement>(`[data-change-start="${index}"]`);
      if (row) pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 3;
    });
    this.destroyRef.onDestroy(() => this.diffRequest?.abort());
    effect(onCleanup => {
      const hash = this.selectedHash();
      const read = this.readChanges();
      this.files.set([]);
      this.fileMessage.set('');
      if (!hash) return;
      if (!read) { this.fileMessage.set('File changes unavailable.'); return; }
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      this.fileMessage.set(null);
      read(hash, controller.signal).then(result => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(result.files)) { this.fileMessage.set('Restart the local API to load changed files.'); return; }
        this.files.set(result.files);
        this.fileMessage.set(result.files.length ? '' : 'No changed files.');
      }).catch(() => {
        if (!controller.signal.aborted) this.fileMessage.set('Could not load changed files.');
      });
    });
    afterRenderEffect(() => {
      const pane = this.historyScroll()?.nativeElement;
      const match = this.currentMatch();
      if (!pane || !match || this.loadingMore()) return;
      const row = pane.querySelector<HTMLElement>(`[data-commit="${CSS.escape(match)}"]`);
      if (!row) return;
      const offset = row.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      // Reveal the match inside History without scrolling the page or moving focus.
      pane.scrollTop += offset - (pane.clientHeight - row.offsetHeight) / 2;
    });
  }

  protected selectCommit(hash: string | null): void {
    this.selectedCommit.set(hash);
  }

  protected jumpToParent(hash: string): void {
    const pane = this.historyScroll()?.nativeElement;
    if (!pane || this.loadingMore()) return;
    const row = pane.querySelector<HTMLElement>(`[data-commit="${CSS.escape(hash)}"]`);
    if (!row) return;
    this.selectCommit(hash);
    row.querySelector<HTMLButtonElement>('button.commit')?.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  dismissSelection(event: Event): void {
    if (event.defaultPrevented || !this.selection()) return;
    event.preventDefault();
    this.selectCommit(null);
  }

  protected navigateRows(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (this.loadingMore() || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const hash = this.selectedCommit();
    const pane = this.historyScroll()?.nativeElement;
    if (!hash || !pane) return;
    const row = pane.querySelector<HTMLElement>(`[data-commit="${CSS.escape(hash)}"]`);
    if (!row) return;
    event.preventDefault();
    const next = (event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling) ?? row;
    if (!(next instanceof HTMLElement) || !next.dataset['commit']) return;
    if (next !== row) this.selectCommit(next.dataset['commit']);
    const button = next.querySelector<HTMLButtonElement>('button.commit');
    button?.classList.add('arrow-focus');
    button?.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  protected moveMatch(direction: -1 | 1): void {
    const matches = this.matches();
    if (this.loadingMore() || !matches.length) return;
    const match = matches[(this.matchIndex() + direction + matches.length) % matches.length];
    this.currentMatch.set(match);
    this.selectCommit(match);
  }

  searchEnter(event: Event): void {
    if (!(event instanceof KeyboardEvent) || !(event.target instanceof HTMLInputElement)
      || event.isComposing || !this.searchTerm()) return;
    event.preventDefault();
    this.moveMatch(event.shiftKey ? -1 : 1);
  }

  protected requestRefresh(): void {
    if (this.history().state === 'loading' || this.loadingMore()) return;
    this.refresh.emit();
  }

  protected async copyCommit(commit: GitGraphCommit): Promise<void> {
    const copied = await copyTextToClipboard(gitCommitClipboardText(commit));
    if (!this.destroyRef.destroyed) {
      this.copyFeedback.emit(copied ? 'Commit row copied' : 'Could not copy the commit row');
    }
  }

  protected isRecent(timestamp: string): boolean {
    return Date.parse(timestamp) > Date.now() - dayMs;
  }
}
