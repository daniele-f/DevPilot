import { LoadingDots } from './loading-dots';
import { Icon } from './icon';
import { ErrorNotice } from './error-notice';
import { REPOSITORY } from '../core/repository';
import { Component, DestroyRef, OnChanges, SimpleChanges, inject, input, output, signal } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { Project } from '../core/models';
import { message } from '../core/store';

@Component({
  selector: 'dp-codex-connection-setup',
  imports: [LoadingDots, ErrorNotice, Icon],
  template: `
    @if (client) {
      <section aria-labelledby="project-folder-heading">
        <h3 id="project-folder-heading">Project folder</h3>
        <p id="folder-help" class="muted">Choose the folder DevPilot and Codex use for this project. Changing it won’t move or copy your files.</p>
        <div class="project-folder-input" role="group" aria-labelledby="project-folder-heading" aria-describedby="folder-help">
          <p class="folder-path" [class.muted]="!cwd" aria-live="polite">
            <dp-icon name="folder" />
            <span tabindex="0" role="group" aria-label="Project folder path">{{cwd || (loading() ? 'Loading folder…' : 'No folder selected')}}</span>
          </p>
          @if (desktop() && repo?.pickProjectFolder) {
            <button type="button" class="secondary" (click)="browse()" [disabled]="!loaded() || saving() || picking()">
              @if (picking()) { Choosing folder<dp-loading-dots /> } @else { Browse }
            </button>
          }
        </div>
        @if (desktop() && repo?.pickProjectFolder) {
          <div class="folder-actions">
            <button type="button" class="primary" (click)="save()" [disabled]="!canSave()">
              @if (saving()) { <span>Saving<dp-loading-dots /></span> } @else { Save changes }
            </button>
            @if (canSave()) {
              <button type="button" class="secondary" (click)="cancel()">Cancel</button>
            }
          </div>
        } @else {
          <p class="muted">Open DevPilot Desktop to choose a different project folder.</p>
        }
        @if (saved()) { <p role="status">Project folder saved.</p> }
        @if (error()) { <dp-error-notice context="Couldn’t load or update the project folder." [error]="error()" /> }
        @if (!loaded() && !loading() && error()) {
          <button type="button" class="secondary" (click)="loadFolder()">Retry</button>
        }
      </section>
    }
  `,
  styles: [`
    :host { display: block; }
    section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
    h3 { font-size: 16px; letter-spacing: 0; margin: 0; }
    p { font-size: 14px; line-height: 1.8; margin: 0; overflow-wrap: anywhere; }
    .folder-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button { justify-self: start; max-width: 100%; white-space: normal; }
    .project-folder-input { margin-top: 0; flex-direction: column; align-items: flex-start; }
    .folder-path {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      width: 100%;
      min-width: 0;
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 6px 10px;
      user-select: text;
      cursor: text;
      caret-color: transparent;
    }
    .folder-path dp-icon { margin-block-start: calc((1lh - 18px) / 2); user-select: none; }
    .folder-path span {
      flex: 1;
      min-width: 0;
      white-space: pre;
      overflow-x: auto;
      overflow-y: hidden;
      scrollbar-width: none;
    }
    .folder-path span::-webkit-scrollbar { display: none; }
    .folder-path span:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  `],
})
export class CodexConnectionSetup implements OnChanges {
  readonly folderChanged = output<void>();
  readonly desktop = input(false);
  protected readonly repo = inject(REPOSITORY, { optional: true });
  readonly picking = signal(false);
  readonly saved = signal(false);
  readonly project = input.required<Project>();
  readonly client = inject(CODEX_RUNS, { optional: true });
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly savedFolder = signal('');
  readonly loaded = signal(false);
  readonly error = signal('');
  cwd = '';
  private generation = 0;
  private destroyed = false;
  constructor() { inject(DestroyRef).onDestroy(() => { this.destroyed = true; this.generation++; }); }
  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['project'] || changes['project'].previousValue?.id === this.project().id) return;
    this.loadFolder();
  }
  protected loadFolder(): void {
    const generation = ++this.generation;
    this.saved.set(false);
    this.loaded.set(false);
    this.picking.set(false);
    this.cwd = ''; this.savedFolder.set(''); this.saving.set(false); this.error.set('');
    if (!this.client) return;
    this.loading.set(true);
    void this.client.config(this.project().id).then(config => {
      if (this.destroyed || generation !== this.generation) return;
      this.cwd = config.cwd; this.savedFolder.set(config.cwd);
      this.loaded.set(true);
    }).catch(e => {
      if (!this.destroyed && generation === this.generation) this.error.set(message(e));
    }).finally(() => {
      if (!this.destroyed && generation === this.generation) this.loading.set(false);
    });
  }
  private folderKey(path: string): string {
    return path.trim().replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  }
  protected canSave(): boolean {
    if (this.saving() || this.picking()) return false;
    return this.loaded() && !!this.cwd.trim() && this.folderKey(this.cwd) !== this.folderKey(this.savedFolder());
  }
  protected cancel(): void {
    if (this.saving() || this.picking()) return;
    this.cwd = this.savedFolder();
    this.error.set('');
  }
  async browse(): Promise<void> {
    if (!this.desktop() || !this.repo?.pickProjectFolder || !this.loaded() || this.saving() || this.picking()) return;
    const generation = this.generation;
    this.saved.set(false);
    this.picking.set(true);
    try {
      const path = await this.repo.pickProjectFolder();
      if (path && !this.destroyed && generation === this.generation) {
        this.cwd = this.folderKey(path) === this.folderKey(this.savedFolder()) ? this.savedFolder() : path;
        this.error.set('');
      }
    } catch (e) {
      if (!this.destroyed && generation === this.generation) this.error.set(message(e));
    } finally {
      if (!this.destroyed && generation === this.generation) this.picking.set(false);
    }
  }
  async save(): Promise<void> {
    if (!this.client || !this.canSave()) return;
    const generation = this.generation;
    const projectId = this.project().id;
    this.saving.set(true); this.error.set('');
    try {
      const config = await this.client.configure(projectId, this.cwd);
      if (this.destroyed || generation !== this.generation) return;
      this.cwd = config.cwd; this.savedFolder.set(config.cwd);
      this.saved.set(true);
      this.folderChanged.emit();
    } catch (e) {
      if (!this.destroyed && generation === this.generation) this.error.set(message(e));
    } finally {
      if (!this.destroyed && generation === this.generation) this.saving.set(false);
    }
  }
}
