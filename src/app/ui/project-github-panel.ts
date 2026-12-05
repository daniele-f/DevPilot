import { afterNextRender, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { GitHubAction, GitHubRepositoryChoice, GitHubResult, ProjectGitHubClient } from '../core/project-github';
import { ConfirmationDialog } from './confirmation-dialog';
import { ErrorNotice } from './error-notice';

@Component({
  selector: 'dp-project-github-panel',
  imports: [ConfirmationDialog, ErrorNotice, FormsModule],
  template: `
    <p class="muted description">Connect an existing repository and choose the base branch for hosted Codex. Connecting does not start a run.</p>
    @if (state().connection; as connection) {
      <p class="connection"><strong>{{ connection.fullName }}</strong> · Base branch <code>{{ connection.baseBranch }}</code></p>
    }
    <p role="status" class="notice">{{ busy() || notice() }}</p>
    @if (error()) { <dp-error-notice [error]="error()" /> }

    @if (state().repositories; as repositories) {
      @if (repositories.length) {
        <form ngNoForm aria-label="Select a GitHub repository and base branch" (submit)="save($event)">
          <label>
            Repository
            <select required [ngModel]="repositoryId()" (ngModelChange)="selectRepository($event)" [disabled]="!!busy()">
              <option value="" disabled>Choose a repository</option>
              @for (repository of repositories; track repository.id) {
                <option [value]="repository.id">{{ repository.fullName }}</option>
              }
            </select>
          </label>
          <label>
            Base branch
            <select required [ngModel]="branch()" (ngModelChange)="branch.set($event)" [disabled]="!!busy() || !branches().length">
              <option value="" disabled>Choose a branch</option>
              @for (name of branches(); track name) {
                <option [value]="name">{{ name }}</option>
              }
            </select>
          </label>
          <div class="actions">
            <button type="submit" class="primary" [disabled]="!!busy() || !branch()">Save connection</button>
            <button type="button" class="secondary" [disabled]="!!busy()" (click)="cancel()">Cancel selection</button>
          </div>
        </form>
      } @else {
        <p class="description muted">No repositories are available to both your GitHub account and the app installation. Check your GitHub access or update the installation.</p>
      }
    }

    @if (state().status && (state().status !== 'unconfigured' || state().connection)) {
      <div class="actions">
        @if (state().status !== 'unconfigured' && !state().repositories?.length) {
          <button type="button" class="primary" [disabled]="!!busy()" (click)="start(false)">
            {{ state().status === 'reconnect' ? 'Reconnect GitHub' : state().connection ? 'Replace repository' : 'Connect GitHub' }}
          </button>
          <button type="button" class="secondary" [disabled]="!!busy()" (click)="start(true)">Use an existing installation</button>
        }
        @if (state().connection) {
          <button type="button" class="secondary" [disabled]="!!busy()" (click)="load()">Check connection</button>
          <button type="button" class="danger" [disabled]="!!busy()" (click)="confirmDisconnect.set(true)">Disconnect repository</button>
        }
      </div>
    } @else if (error()) {
      <button type="button" class="secondary" [disabled]="!!busy()" (click)="load()">Retry</button>
    }
    @if (confirmDisconnect()) {
      <dp-confirmation-dialog title="Disconnect this repository?"
        message="This removes the repository and base branch from this project. The GitHub App stays installed."
        cancelLabel="Keep connection" confirmLabel="Disconnect repository" [busy]="!!busy()"
        (cancelled)="confirmDisconnect.set(false)" (discarded)="disconnect()" />
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .description, .connection, .notice { margin-block-end: 14px; overflow-wrap: anywhere; }
    .notice:empty { margin: 0; }
    .connection strong { color: var(--text); }
    form { display: grid; gap: 12px; max-width: 32rem; margin-block: 16px; }
    label { min-width: 0; }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    dp-error-notice { margin-block-end: 14px; }
  `,
})
export class ProjectGitHubPanel {
  readonly api = input.required<ProjectGitHubClient>();
  readonly projectId = input.required<string>();
  readonly userId = input.required<string>();
  private readonly destroyRef = inject(DestroyRef);
  protected readonly state = signal<GitHubResult>({});
  protected readonly busy = signal('Checking GitHub connection…');
  protected readonly notice = signal('');
  protected readonly error = signal('');
  protected readonly repositoryId = signal('');
  protected readonly branches = signal<string[]>([]);
  protected readonly branch = signal('');
  protected readonly confirmDisconnect = signal(false);

  constructor() {
    afterNextRender(() => {
      this.busy.set('');
      void this.load(this.api().takeCallback(this.projectId(), this.userId()));
    });
  }

  private invoke(action: GitHubAction): Promise<GitHubResult> {
    return this.api().invoke(this.projectId(), action);
  }

  private async perform(label: string, operation: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(label);
    this.notice.set('');
    this.error.set('');
    try { await operation(); }
    catch (error) { this.error.set(error instanceof Error ? error.message : 'The GitHub connection could not be updated.'); }
    finally { this.busy.set(''); }
  }

  protected load(callback: GitHubAction | null = null): Promise<void> {
    return this.perform('Checking GitHub connection…', async () => {
      let requested = false;
      if (callback) {
        try {
          const result = await this.invoke(callback);
          if (this.destroyRef.destroyed) return;
          if (result.url) {
            this.api().navigate(result.url, this.projectId(), this.userId());
            return;
          }
          requested = result.requested === true;
        } catch (error) {
          this.error.set(error instanceof Error ? error.message : 'GitHub authorization could not be completed.');
        }
      }
      this.updateStatus(await this.invoke({ action: 'status' }));
      if (requested) this.notice.set('GitHub installation approval is pending. After approval, use the existing installation to finish connecting.');
    });
  }

  private updateStatus(result: GitHubResult): void {
    this.state.set(result);
    this.repositoryId.set('');
    this.branch.set('');
    this.branches.set([]);
    if (result.status === 'reconnect') this.notice.set('GitHub no longer grants access to the saved repository or branch. Reconnect GitHub to restore access.');
    if (result.status === 'unverified') this.notice.set('GitHub access could not be checked. Try checking the connection again.');
    if (result.status === 'unconfigured') this.notice.set('GitHub connections are not configured on this deployment.');
    if (result.status === 'disconnected' && !result.repositories) this.notice.set('No repository connected.');
  }

  protected start(existing: boolean): Promise<void> {
    return this.perform('Opening GitHub…', async () => {
      const { url } = await this.invoke({ action: 'start', existing });
      if (this.destroyRef.destroyed) return;
      if (url) this.api().navigate(url, this.projectId(), this.userId());
      else this.updateStatus(await this.invoke({ action: 'status' })); // In-place showcase sample.
    });
  }

  protected selectRepository(id: string): Promise<void> {
    const repository: GitHubRepositoryChoice | undefined = this.state().repositories?.find(repo => String(repo.id) === id);
    return this.perform('Loading GitHub branches…', async () => {
      this.repositoryId.set(id);
      this.branch.set('');
      this.branches.set([]);
      if (!repository) return;
      const { branches = [] } = await this.invoke({ action: 'branches', repositoryId: repository.id });
      this.branches.set(branches);
      if (branches.includes(repository.defaultBranch)) this.branch.set(repository.defaultBranch);
      if (!branches.length) this.notice.set('This repository has no branches. Choose another repository or add a branch in GitHub.');
    });
  }

  protected save(event: Event): void {
    event.preventDefault();
    const repositoryId = Number(this.repositoryId());
    const branch = this.branch();
    if (!repositoryId || !branch) return;
    void this.perform('Saving GitHub connection…', async () => {
      this.updateStatus(await this.invoke({ action: 'connect', repositoryId, branch }));
      this.notice.set('GitHub repository connected.');
    });
  }

  protected cancel(): Promise<void> {
    return this.perform('Canceling selection…', async () => {
      await this.invoke({ action: 'cancel' });
      this.updateStatus(await this.invoke({ action: 'status' }));
    });
  }

  protected disconnect(): Promise<void> {
    return this.perform('Disconnecting GitHub…', async () => {
      try { this.updateStatus(await this.invoke({ action: 'disconnect' })); }
      finally { this.confirmDisconnect.set(false); }
    });
  }
}
