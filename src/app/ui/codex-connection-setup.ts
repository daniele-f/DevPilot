import { LoadingDots } from './loading-dots';
import { ErrorNotice } from './error-notice';
import { CardText } from './card-references';
import { REPOSITORY } from '../core/repository';
import { Component, DestroyRef, OnChanges, SimpleChanges, inject, input, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { Project } from '../core/models';
import { message } from '../core/store';

@Component({
  selector: 'dp-codex-connection-setup',
  imports: [LoadingDots, CardText, ErrorNotice],
  template: `
    @if (client) {
      <section class="local-codex-setup" aria-labelledby="local-codex-heading">
        <h3 id="local-codex-heading">{{heading()}}</h3>
        <p>Set up Codex for <strong><dp-card-text [text]="project().name" [links]="false" /></strong> here. Then use <strong>Work on this story</strong> on any story in this project.</p>
        <p class="muted">Install or open Codex on this computer and sign in with ChatGPT. DevPilot uses that sign-in. Brainstorm is read-only. Implementation can edit project files.</p>
        @if (loading()) { <p class="muted" role="status">Loading local Codex connection<dp-loading-dots /></p> }
        <span class="folder-label" id="local-codex-folder-label">Local project folder</span>
        <div class="project-folder-input" role="group" aria-labelledby="local-codex-folder-label" aria-describedby="folder-help">
          <p class="folder-path" [class.muted]="!cwd" aria-live="polite">{{cwd || (loading() ? 'Loading folder…' : 'No folder selected')}}</p>
          @if (desktop() && repo?.pickProjectFolder) {
            <button type="button" class="secondary" (click)="browse()" [disabled]="loading() || saving() || picking()">
              @if (picking()) { Choosing folder<dp-loading-dots /> } @else { Browse }
            </button>
          }
        </div>
        <p id="folder-help" class="muted">
          @if (desktop() && repo?.pickProjectFolder) {
            Choose Browse to select the local folder, then {{ savedFolder() ? 'update' : 'save' }} the Codex connection for this project.
          } @else {
            Open DevPilot Desktop to choose a different project folder.
          }
        </p>
        <button type="button" class="primary" (click)="save()" [disabled]="loading() || saving() || picking() || !cwd.trim()">
          @if (saving()) { <span>Saving<dp-loading-dots /></span> } @else { {{ savedFolder() ? 'Update Codex connection' : 'Save Codex connection' }} }
        </button>
        @if (savedFolder() && savedFolder() === cwd) { <p class="muted" role="status">Local Codex configured for this project.</p> }
        @if (error()) { <dp-error-notice context="Couldn’t complete Codex setup." [error]="error()" /> }
      </section>
    }
  `,
  styles: [`
    .local-codex-setup { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; background: var(--panel); border: 1px solid var(--border); border-radius: 9px; padding: 20px; margin-bottom: 24px; }
    h3 { font-size: 16px; letter-spacing: 0; margin: 0; }
    p { font-size: 14px; line-height: 1.8; margin: 0; overflow-wrap: anywhere; }
    .folder-label { font-size: 13px; }
    button { justify-self: start; max-width: 100%; white-space: normal; }
    .project-folder-input { margin-top: 0; flex-direction: column; align-items: flex-start; }
    .folder-path {
      width: 100%;
      min-width: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      user-select: text;
      cursor: default;
      caret-color: transparent;
    }
  `],
})
export class CodexConnectionSetup implements OnChanges {
  readonly desktop = input(false);
  protected readonly repo = inject(REPOSITORY, { optional: true });
  readonly picking = signal(false);
  readonly heading = input('Run Codex from DevPilot');
  readonly project = input.required<Project>();
  readonly client = inject(CODEX_RUNS, { optional: true });
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly savedFolder = signal('');
  readonly error = signal('');
  cwd = '';
  private generation = 0;
  private destroyed = false;
  constructor() { inject(DestroyRef).onDestroy(() => { this.destroyed = true; this.generation++; }); }
  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['project'] || changes['project'].previousValue?.id === this.project().id) return;
    const generation = ++this.generation;
    this.picking.set(false);
    this.cwd = ''; this.savedFolder.set(''); this.saving.set(false); this.error.set('');
    if (!this.client) return;
    this.loading.set(true);
    void this.client.config(this.project().id).then(config => {
      if (this.destroyed || generation !== this.generation) return;
      this.cwd = config.cwd; this.savedFolder.set(config.cwd);
    }).catch(e => {
      if (!this.destroyed && generation === this.generation) this.error.set(message(e));
    }).finally(() => {
      if (!this.destroyed && generation === this.generation) this.loading.set(false);
    });
  }
  async browse(): Promise<void> {
    if (!this.desktop() || !this.repo?.pickProjectFolder || this.loading() || this.saving() || this.picking()) return;
    const generation = this.generation;
    this.picking.set(true);
    try {
      const path = await this.repo.pickProjectFolder();
      if (path && !this.destroyed && generation === this.generation) {
        this.cwd = path;
        this.error.set('');
      }
    } catch (e) {
      if (!this.destroyed && generation === this.generation) this.error.set(message(e));
    } finally {
      if (!this.destroyed && generation === this.generation) this.picking.set(false);
    }
  }
  async save(): Promise<void> {
    if (!this.client || this.loading() || this.saving() || this.picking() || !this.cwd.trim()) return;
    const generation = this.generation;
    const projectId = this.project().id;
    this.saving.set(true); this.error.set('');
    try {
      const config = await this.client.configure(projectId, this.cwd);
      if (this.destroyed || generation !== this.generation) return;
      this.cwd = config.cwd; this.savedFolder.set(config.cwd);
    } catch (e) {
      if (!this.destroyed && generation === this.generation) this.error.set(message(e));
    } finally {
      if (!this.destroyed && generation === this.generation) this.saving.set(false);
    }
  }
}
