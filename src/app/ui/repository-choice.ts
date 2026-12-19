import { NgTemplateOutlet } from '@angular/common';
import { InlineNotice } from './inline-notice';
import { Component, DestroyRef, OnChanges, inject, input, output, signal } from '@angular/core';
import { CODEX_RUNS, type RepositoryChoiceRequest, type RepositoryState } from '../core/codex-runs';
import { message } from '../core/store';
import { ErrorNotice } from './error-notice';
import { LoadingDots } from './loading-dots';

@Component({
  selector: 'dp-repository-choice',
  imports: [ErrorNotice, InlineNotice, LoadingDots, NgTemplateOutlet],
  template: `
    @if (state(); as repo) {
      @if (wizard()) { <p class="path">{{repo.cwd}}</p> }
      @if (!wizard() && (repo.status === 'none' ? repo.mode === 'direct' : repo.saved || repo.status === 'ready')) {
        <p><strong>Current mode: {{repo.mode === 'git' ? 'Use Git' : 'Working without Git'}}</strong></p>
      }
      @if (repo.status === 'none' && repo.mode === 'git') {
        <p>The saved Git repository is missing. Check the project folder before setting up Git again.</p>
      } @else if (repo.status === 'unavailable') {
        <p>DevPilot couldn’t verify this repository. Check Git and the project folder, then retry.</p>
      }
      <ng-template #explanation>
        @if (repo.status === 'ready') {
          <p>Git repository detected. DevPilot can use its existing history and give each story a separate worktree.</p>
        } @else if (repo.status !== 'unavailable' && repo.hasFiles) {
          @if (repo.status === 'none') {
            <p>@if (wizard()) {<strong>Set up Git (recommended)</strong>} @else {Setting up Git} creates a local repository without staging or committing files. No GitHub account is needed.</p>
          } @else {
            <p>Git is initialized, but there are no commits yet.</p>
          }
          <p>To use Git, make the first commit yourself so you can choose which files to include. Then reload this section. DevPilot won’t commit your files.</p>
        } @else if (repo.status !== 'unavailable') {
          @if (wizard()) { <p><strong>Set up Git (recommended)</strong></p> }
          <p>Keep changes separate for each story. DevPilot creates an empty starting commit locally. No GitHub account or upload is needed.</p>
        }
        <p>Without Git, Codex edits this folder directly, one build at a time. DevPilot saves a local backup before each build. Test changes in this folder. Stories with existing Git worktrees keep using them.</p>
      </ng-template>
      @if (wizard()) {
        <ng-container [ngTemplateOutlet]="explanation" />
      } @else {
        <dp-inline-notice type="info">
          <ng-container [ngTemplateOutlet]="explanation" />
        </dp-inline-notice>
      }
      <div class="actions">
        @if (repo.status === 'ready' || repo.status === 'none' || (repo.status === 'empty' && !repo.hasFiles)) {
          <button type="button" class="primary" [disabled]="busy() || (!wizard() && repo.saved && repo.mode === 'git' && repo.status === 'ready')"
            (click)="choose('git')">{{repo.status === 'ready' ? 'Use existing repository' : wizard() ? 'Set up Git' : 'Set up Git (recommended)'}}</button>
        } @else {
          <button type="button" class="secondary" [disabled]="busy()" (click)="reload()">Reload</button>
        }
        @if (wizard() || repo.mode !== 'direct') {
          <button type="button" class="secondary" [disabled]="busy()"
            (click)="choose('direct')">Continue without Git</button>
        }
      </div>
    }
    @if (busy()) { <p role="status">{{state() ? 'Saving choice' : 'Checking folder'}}<dp-loading-dots /></p> }
    @if (saved() && !wizard()) { <p role="status">Repository settings saved.</p> }
    @if (error()) {
      <dp-error-notice [error]="error()" />
      <button type="button" class="secondary" (click)="reload()">Reload repository settings</button>
    }
  `,
  styles: [`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
    p { margin: 0; line-height: 1.6; max-width: 70ch; }
    dp-inline-notice p + p { margin-block-start: 10px; }
    .path { overflow-wrap: anywhere; user-select: text; font-weight: 600; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; }
    button { justify-self: start; white-space: normal; }
  `],
})
export class RepositoryChoice implements OnChanges {
  readonly projectId = input.required<string>();
  readonly wizard = input(false);
  readonly sample = input(false);
  readonly chosen = output<void>();
  readonly busy = signal(false);
  protected readonly state = signal<RepositoryState | null>(null);
  protected readonly error = signal('');
  protected readonly saved = signal(false);
  private readonly client = inject(CODEX_RUNS, { optional: true });
  private version = 0;
  constructor() { inject(DestroyRef).onDestroy(() => this.version++); }
  ngOnChanges() { this.reload(); }
  reload() { this.state.set(null); void this.request(); }
  protected choose(mode: RepositoryState['mode']) {
    const current = this.state();
    if (current && !this.busy()) void this.request({ mode, cwd: current.cwd, status: current.status,
      initializeOnly: mode === 'git' && current.status === 'none' && current.hasFiles });
  }
  private async request(choice?: RepositoryChoiceRequest) {
    const version = ++this.version;
    this.busy.set(true);
    this.error.set('');
    this.saved.set(false);
    try {
      if (!this.sample() && !this.client?.repository) throw new Error('Open the local workspace to choose a repository.');
      const result: RepositoryState = this.sample()
        ? { cwd: 'Sample project', mode: choice?.mode ?? 'direct', saved: !!choice, status: choice?.mode === 'git' ? 'ready' : 'none', hasFiles: false }
        : await this.client!.repository!(this.projectId(), choice);
      if (version !== this.version) return;
      this.state.set(result);
      if (choice && !choice.initializeOnly) { this.saved.set(true); this.chosen.emit(); }
    } catch (e) {
      if (version === this.version) this.error.set(message(e));
    } finally { if (version === this.version) this.busy.set(false); }
  }
}
