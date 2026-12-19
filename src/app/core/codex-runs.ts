import { InjectionToken } from '@angular/core';
import { LocalApi, LocalApiError } from './local';
import { Item, Project } from './models';
import type { GitGraphHistory, GitGraphPage, GitLogFilters, GitFileChange } from './git-graph';
import type { StashClient } from './git-stashes';

export interface CodexQuestion {
  id: string;
  header: string;
  question: string;
  options?: { label: string; description: string }[] | null;
}
export interface CodexRequest {
  id: string | number;
  kind: 'approval' | 'question';
  method: string;
  canRemember?: boolean;
  params: {
    reason?: string;
    command?: string;
    cwd?: string;
    grantRoot?: string;
    networkApprovalContext?: { host: string; protocol: string };
    questions?: CodexQuestion[];
  };
  item?: { changes?: { path: string; diff: string }[] };
}
export interface CodexAttention {
  proposal_action?: 'start_brainstorm' | null;
  external_action?: string | null;
  kind: 'question' | 'proposal' | 'action_required';
  answer_type?: 'yes_no' | 'multiple_choice' | 'free_text' | null;
  suggested_answer?: string | null;
  options: { label: string; value: string }[];
}
export type CodexAttentionAction = 'approve_proposal' | 'retry' | 'recover_session' | 'finish_brainstorm' | 'stop_brainstorm' | 'resolve_conflicts';
export interface BrainstormThread {
  id: string;
  note_id: string | null;
  created_at: string;
  closed_at: string | null;
  messages?: { sequence: number; author: 'user' | 'codex'; body: string; created_at: string }[];
}
export interface RepositoryState {
  cwd: string;
  status: 'none' | 'empty' | 'ready' | 'unavailable';
  mode: 'git' | 'direct';
  saved: boolean;
  hasFiles: boolean;
}

export type RepositoryChoiceRequest = Pick<RepositoryState, 'mode' | 'cwd' | 'status'> & { initializeOnly?: boolean };

export interface CodexRun {
  workspace_mode?: 'direct' | 'worktree' | null;
  mode?: 'brainstorm' | 'implementation' | null;
  worktree?: CardWorktree | null;
  preview?: { status: 'stopped' | 'starting' | 'running' | 'stopping' | 'failed'; url: string; error: string };
  brainstorm_thread_id?: string | null;
  brainstorm_finished?: number;
  id: string;
  status: 'starting' | 'running' | 'waiting' | 'review' | 'needs_input' | 'failed' | 'interrupted';
  cwd: string;
  thread_id: string | null;
  summary: string;
  pending: CodexRequest[];
  attention?: CodexAttention | null;
  conflict_recovery_pending?: boolean;
  recovery_available?: boolean;
  recovery_status?: 'starting' | 'recovered' | 'failed' | null;
}
export interface CardWorktree {
  creation_head?: string | null;
  target_item_id?: string | null;
  project_target_branch?: string | null;
  conflicted?: boolean;
  root: string;
  path: string;
  branch: string;
  target_branch: string;
  merge_mode: 'managed' | 'manual';
  status: 'working' | 'prepared' | 'accepted' | 'merged' | 'manual';
  review_head: string | null;
  review_base: string | null;
}
export type CardWorkspaceAction = 'start-preview' | 'stop-preview' | 'prepare' | 'merge' | 'manual' | 'managed' | 'destination';
export interface WorkspaceOptions { approved?: boolean; head?: string; base?: string; destination?: 'source' | 'project'; }
export interface ForkOptions {
  title: string;
  description: string;
  source_head: string;
  has_commits: boolean;
  has_uncommitted: boolean;
  ask: boolean;
  include_uncommitted: boolean;
}
export interface ForkRequest {
  title: string;
  description: string;
  include_uncommitted: boolean;
  expected_head?: string;
  expected_has_uncommitted?: boolean;
}
export interface CardToolPermissions {
  auto_approve: boolean;
  project_auto_approve: boolean;
  effective_auto_approve: boolean;
}
export interface CodexUsageWindow {
  remainingPercent: number;
  resetsAt: number | null;
}

export interface CodexUsage {
  fiveHour: CodexUsageWindow | null;
  weekly: CodexUsageWindow | null;
}

export interface CodexHostStats {
  percent: number | null;
  memoryBytes?: number | null;
  memoryPercent?: number | null;
}

export interface CodexClient {
  stashes?: StashClient;
  storyChangedFiles?(itemId: string, signal: AbortSignal): Promise<{ files: GitFileChange[] | null }>;
  storyFileDiff?(itemId: string, path: string, signal: AbortSignal, full: boolean): Promise<{ patch: string }>;
  gitChanges?(projectId: string, hash: string, signal: AbortSignal): Promise<{ files: GitFileChange[] }>;
  gitFileDiff?(projectId: string, hash: string, file: string, signal: AbortSignal, full?: boolean): Promise<{ patch: string }>;
  gitGraph?(projectId: string, signal: AbortSignal, page?: GitGraphPage, filters?: GitLogFilters): Promise<GitGraphHistory>;
  models?(projectId: string): Promise<CodexModel[]>;
  modelPreference?(scope: 'projects' | 'items', id: string, value?: string | null): Promise<{ model: string | null }>;
  statsUsage?(signal: AbortSignal): Promise<CodexUsage | null>;
  statsCpu?(signal: AbortSignal): Promise<CodexHostStats>;
  forkOptions?(itemId: string): Promise<ForkOptions>;
  fork?(itemId: string, value: ForkRequest): Promise<Item>;
  textSettings?(projectId: string, automaticRewriting?: boolean): Promise<TextRewriteSettings>;
  rewrite?(projectId: string, field: 'title' | 'description' | 'criterion' | 'note', text: string, signal?: AbortSignal, requestId?: string, generateTitle?: boolean): Promise<{ text: string; title?: string }>;
  cancelRewrite?(projectId: string, requestId: string): Promise<void>;
  projectPermissions?(projectId: string, autoApprove?: boolean): Promise<{ auto_approve: boolean }>;
  cardPermissions?(itemId: string, autoApprove?: boolean): Promise<CardToolPermissions>;
  workspaceAction?(itemId: string, action: CardWorkspaceAction, approval?: WorkspaceOptions): Promise<CodexRun>;
  threads?(itemId: string): Promise<BrainstormThread[]>;
  thread?(itemId: string, id: string): Promise<BrainstormThread>;
  overview?(): Promise<CodexOverview[]>;
  repository?(projectId: string, choice?: RepositoryChoiceRequest): Promise<RepositoryState>;
  config(projectId: string): Promise<{ cwd: string; repository_mode?: 'git' | 'direct' }>;
  configure(projectId: string, cwd: string): Promise<{ cwd: string }>;
  state(itemId: string): Promise<CodexRun | null>;
  start(itemId: string, message?: string, mode?: 'implementation' | 'brainstorm', action?: CodexAttentionAction): Promise<CodexRun>;
  reply(itemId: string, value: { request_id: string | number; decision?: 'accept' | 'acceptRemembered' | 'decline'; answers?: Record<string, string> }): Promise<CodexRun>;
  stop(itemId: string): Promise<CodexRun>;
}
export const CODEX_RUNS = new InjectionToken<CodexClient>('Local Codex runs');
export interface CodexModel {
  id: string;
  label: string;
}
export interface TextRewriteSettings {
  automatic_rewriting: boolean;
}
export class LocalCodexRuns implements CodexClient {
  private readonly modelCatalogs = new Map<string, { expires: number; result: Promise<CodexModel[]> }>();
  private readonly storyModelSaves = new Map<string, Promise<{ model: string | null }>>();

  constructor(private readonly api: LocalApi) {}
  private stashPath(projectId: string): string {
    return `/projects/${encodeURIComponent(projectId)}/git-stashes`;
  }
  readonly stashes: StashClient = {
    list: projectId => this.api.call(this.stashPath(projectId)),
    inspect: (projectId, hash) => this.api.call(this.stashPath(projectId) + '/' + encodeURIComponent(hash)),
    create: (projectId, worktree, includeUntracked, message) =>
      this.api.call(this.stashPath(projectId), 'POST', { worktree, includeUntracked, message }),
    apply: (projectId, worktree, hash) =>
      this.api.call(this.stashPath(projectId) + '/' + encodeURIComponent(hash) + '/apply', 'POST', { worktree }),
  };

  storyChangedFiles(itemId: string, signal: AbortSignal): Promise<{ files: GitFileChange[] | null }> {
    return this.api.call(`/items/${encodeURIComponent(itemId)}/changed-files`, 'GET', undefined, signal);
  }
  storyFileDiff(itemId: string, path: string, signal: AbortSignal, full: boolean): Promise<{ patch: string }> {
    const query = new URLSearchParams({ file: path });
    if (full) query.set('context', 'full');
    return this.api.call(`/items/${encodeURIComponent(itemId)}/changed-files?${query}`, 'GET', undefined, signal);
  }
  gitChanges(projectId: string, hash: string, signal: AbortSignal): Promise<{ files: GitFileChange[] }> {
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/git-graph?commit=${encodeURIComponent(hash)}`, 'GET', undefined, signal);
  }
  gitFileDiff(projectId: string, hash: string, file: string, signal: AbortSignal, full = false): Promise<{ patch: string }> {
    const query = new URLSearchParams({ commit: hash, file });
    if (full) query.set('context', 'full');
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/git-graph?${query}`, 'GET', undefined, signal);
  }
  gitGraph(projectId: string, signal: AbortSignal, page?: GitGraphPage, filters?: GitLogFilters): Promise<GitGraphHistory> {
    const query = '?' + new URLSearchParams({ ...filters, ...(page ? { offset: String(page.offset), snapshot: page.snapshot } : {}) });
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/git-graph${query}`, 'GET', undefined, signal);
  }
  models(projectId: string): Promise<CodexModel[]> {
    const cached = this.modelCatalogs.get(projectId);
    if (cached && Date.now() < cached.expires) return cached.result;
    const result = this.api.call<CodexModel[]>(`/projects/${encodeURIComponent(projectId)}/codex-model-options`)
      .catch(error => {
        if (this.modelCatalogs.get(projectId)?.result === result) this.modelCatalogs.delete(projectId);
        throw error;
      });
    this.modelCatalogs.set(projectId, { expires: Date.now() + 60_000, result });
    return result;
  }
  async modelPreference(scope: 'projects' | 'items', id: string, value?: string | null): Promise<{ model: string | null }> {
    const path = `/${scope}/${encodeURIComponent(id)}/codex-model-preference`;
    const pending = scope === 'items' ? this.storyModelSaves.get(id) : undefined;
    if (value === undefined) {
      await pending?.catch(() => {});
      return this.api.call(path);
    }
    if (scope === 'projects') return this.api.call(path, 'PUT', { model: value });
    // A composer can be replaced while its save is still in flight.
    const save = (pending?.catch(() => {}) ?? Promise.resolve())
      .then(() => this.api.call<{ model: string | null }>(path, 'PUT', { model: value }));
    this.storyModelSaves.set(id, save);
    try { return await save; }
    finally {
      if (this.storyModelSaves.get(id) === save) this.storyModelSaves.delete(id);
    }
  }
  statsUsage(signal: AbortSignal): Promise<CodexUsage | null> {
    return this.api.call('/codex/stats/usage', 'GET', undefined, signal);
  }
  statsCpu(signal: AbortSignal): Promise<CodexHostStats> {
    return this.api.call('/codex/stats/cpu', 'GET', undefined, signal);
  }
  forkOptions(itemId: string): Promise<ForkOptions> { return this.api.call(`/items/${encodeURIComponent(itemId)}/fork`); }
  fork(itemId: string, value: ForkRequest): Promise<Item> {
    return this.api.call(`/items/${encodeURIComponent(itemId)}/fork`, 'POST', value);
  }
  textSettings(projectId: string, automaticRewriting?: boolean): Promise<TextRewriteSettings> {
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/codex/text-settings`, automaticRewriting === undefined ? 'GET' : 'PUT', automaticRewriting === undefined ? undefined : { automatic_rewriting: automaticRewriting });
  }
  rewrite(projectId: string, field: 'title' | 'description' | 'criterion' | 'note', text: string, signal?: AbortSignal, requestId?: string, generateTitle?: boolean): Promise<{ text: string; title?: string }> {
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/codex/rewrite`, 'POST', { field, text, request_id: requestId, generate_title: generateTitle }, signal);
  }
  cancelRewrite(projectId: string, requestId: string): Promise<void> {
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/codex/rewrite/cancel`, 'POST', { request_id: requestId });
  }
  projectPermissions(projectId: string, autoApprove?: boolean): Promise<{ auto_approve: boolean }> {
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/codex/permissions`, autoApprove === undefined ? 'GET' : 'PUT', autoApprove === undefined ? undefined : { auto_approve: autoApprove });
  }
  cardPermissions(itemId: string, autoApprove?: boolean): Promise<CardToolPermissions> {
    return this.api.call(`/items/${encodeURIComponent(itemId)}/codex/permissions`, autoApprove === undefined ? 'GET' : 'PUT', autoApprove === undefined ? undefined : { auto_approve: autoApprove });
  }
  async workspaceAction(itemId: string, action: CardWorkspaceAction, approval?: WorkspaceOptions): Promise<CodexRun> {
    const path = `/items/${encodeURIComponent(itemId)}/codex`;
    const run = await this.api.call<CodexRun>(`${path}/${action}`, 'POST', approval ?? {});
    // The API stays alive through backend edits. Older prepare handlers only
    // prepare Git; keep the action pending until their preview is also started.
    if (action === 'prepare' && run.worktree?.status === 'prepared'
      && (!run.preview || run.preview.status === 'stopped')) {
      return this.api.call<CodexRun>(`${path}/start-preview`, 'POST', {});
    }
    return run;
  }
  threads(itemId: string): Promise<BrainstormThread[]> { return this.api.call(`/items/${encodeURIComponent(itemId)}/brainstorms`); }
  thread(itemId: string, id: string): Promise<BrainstormThread> { return this.api.call(`/items/${encodeURIComponent(itemId)}/brainstorms/${encodeURIComponent(id)}`); }
  async overview(): Promise<CodexOverview[]> {
    try { return await this.api.call('/codex/runs'); }
    catch (error) {
      // The launcher deliberately keeps the API alive through backend edits.
      // Older running APIs still expose authoritative per-story run state.
      if (!(error instanceof LocalApiError) || error.status !== 404) throw error;
      const projects = await this.api.call<Project[]>('/projects');
      const result: CodexOverview[] = [];
      for (const project of projects) {
        const items = await this.api.call<Item[]>(`/projects/${encodeURIComponent(project.id)}/items`);
        const candidates = items.filter(item => !item.archived_at);
        for (let offset = 0; offset < candidates.length; offset += 6) {
          const batch = await Promise.all(candidates.slice(offset, offset + 6).map(async item => {
            try {
              const run = await this.state(item.id);
              const brainstormFinished = Boolean(run?.brainstorm_finished);
              const status = brainstormFinished ? null : run?.status ?? null;
              const assignedAction = item.next_actor === 'user' && item.status !== 'done' && (!brainstormFinished || item.next_action);
              return ['starting', 'running', 'waiting', 'needs_input', 'failed'].includes(status ?? '') || ['starting', 'running'].includes(run?.preview?.status ?? '') || item.status === 'testing' || assignedAction
                ? { item, project_name: project.name, status, brainstorm_finished: brainstormFinished, preview: run?.preview, worktree: run?.worktree, approval: run?.pending.some(request => request.kind === 'approval') ?? false } : null;
            } catch (error) {
              if (error instanceof LocalApiError && error.status === 404) return null;
              throw error;
            }
          }));
          for (const entry of batch) if (entry) result.push(entry);
        }
      }
      return result;
    }
  }
  repository(projectId: string, choice?: RepositoryChoiceRequest): Promise<RepositoryState> {
    return this.api.call('/projects/' + encodeURIComponent(projectId) + '/codex/repository', choice ? 'PUT' : 'GET', choice);
  }
  config(projectId: string): Promise<{ cwd: string; repository_mode?: 'git' | 'direct' }> { return this.api.call(`/projects/${encodeURIComponent(projectId)}/codex`); }
  configure(projectId: string, cwd: string): Promise<{ cwd: string }> { return this.api.call(`/projects/${encodeURIComponent(projectId)}/codex`, 'PUT', { cwd }); }
  state(itemId: string): Promise<CodexRun | null> { return this.api.call(`/items/${encodeURIComponent(itemId)}/codex`); }
  async start(itemId: string, message?: string, mode?: 'implementation' | 'brainstorm', action?: CodexAttentionAction): Promise<CodexRun> {
    const pending = this.storyModelSaves.get(itemId);
    if (pending) await pending;
    return this.api.call(`/items/${encodeURIComponent(itemId)}/codex`, 'POST', {
      ...(mode ? { mode } : {}), ...(action ? { action } : {}),
      ...(message?.trim() ? { message: message.trim() } : {}),
    });
  }
  reply(itemId: string, value: { request_id: string | number; decision?: 'accept' | 'acceptRemembered' | 'decline'; answers?: Record<string, string> }): Promise<CodexRun> { return this.api.call(`/items/${encodeURIComponent(itemId)}/codex/reply`, 'POST', value); }
  stop(itemId: string): Promise<CodexRun> { return this.api.call(`/items/${encodeURIComponent(itemId)}/codex/stop`, 'POST', {}); }
}
export interface CodexOverview {
  item: import('./models').Item;
  status: CodexRun['status'] | null;
  brainstorm_finished?: boolean;
  project_name?: string;
  preview?: CodexRun['preview'];
  worktree?: CardWorktree | null;
  approval: boolean;
}
