import { signal } from "@angular/core";
import { errorText, requestFailure } from './error-info';
import { Account, AccountAuth, AccountDisplayName } from "./auth";
import { ProjectLocation, Repository, SetupAction, StoryView } from "./repository";
import { NoteEvent } from "./note-events";
import { CardImage, NoteImageUpload } from './note-images';
import type { ProjectPlanning } from './project-planning';
import { parseStashWorktree, type StashWorktree } from './git-stashes';
import {
  Item,
  Activity,
  ItemDraft,
  Note,
  Project,
  validateItem,
  validateName,
} from "./models";

export class LocalApiError extends Error {
  constructor(readonly status: number, message: string, readonly stashWorktree?: StashWorktree, readonly discarded = false) { super(message); }
}

export class LocalApi {
  constructor(
    private readonly request: typeof fetch = (input, options) =>
      fetch(input, options),
  ) {}
  async call<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal, keepalive = false): Promise<T> {
    let response: Response;
    try {
      response = await this.request(`/api${path}`, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-DevPilot-Local": "1" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(signal ? { signal } : {}),
        ...(keepalive ? { keepalive } : {}),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new LocalApiError(0, requestFailure(path, method, 0, errorText(error)));
    }
    let data: unknown;
    try { data = await response.json(); }
    catch {
      throw new LocalApiError(response.status, requestFailure(path, method, response.status, 'The server response was not valid JSON.'));
    }
    if (!response.ok)
      throw new LocalApiError(response.status, requestFailure(path, method, response.status,
        data && typeof data === 'object' && 'message' in data && typeof data.message === 'string' ? data.message : 'The server did not provide an explanation.'),
        data && typeof data === 'object' && 'stashWorktree' in data ? parseStashWorktree(data.stashWorktree) : undefined,
        !!data && typeof data === 'object' && 'discarded' in data && data.discarded === true);
    return data as T;
  }
}

/** Development login is backed by the local SQLite API, never Supabase. */
export class LocalAuth implements AccountAuth {
  readonly local = true;
  readonly user = signal<Account | null>(null);
  readonly ready = signal(false);
  readonly recovery = signal(false);
  private readonly restoration = new AbortController();
  constructor(private readonly api: LocalApi) {
    void this.restoreSession();
  }
  private async restoreSession(): Promise<void> {
    const cancelled = this.restoration.signal;
    try {
      for (const delay of [0, 250, 500, 1000, 2000, 4000, 8000, 8000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (cancelled.aborted) return;
        const timeout = AbortSignal.timeout(4000);
        try {
          const user = await this.api.call<Account | null>("/auth/session", "GET", undefined,
            AbortSignal.any([cancelled, timeout]));
          if (!cancelled.aborted) this.user.set(user);
          return;
        } catch (error) {
          const unavailable = error instanceof LocalApiError && (error.status === 0 || error.status >= 500);
          if (cancelled.aborted || (!unavailable && !timeout.aborted)) return;
        }
      }
    } finally {
      this.ready.set(true);
    }
  }
  private finishAuthentication(user: Account | null): void {
    this.restoration.abort();
    this.user.set(user);
    this.ready.set(true);
  }
  async signIn(username: string, password: string, remember = false): Promise<void> {
    const user = await this.api.call<Account>("/auth/login", "POST", {
      username: username.trim(),
      password,
      remember,
    });
    this.finishAuthentication(user);
  }
  async signOut(): Promise<void> {
    await this.api.call("/auth/logout", "POST");
    this.finishAuthentication(null);
  }
  async signUp(): Promise<boolean> {
    throw new Error("Account registration is available in production.");
  }
  async resetPassword(): Promise<void> {
    throw new Error("Password recovery is available in production.");
  }
  async updatePassword(): Promise<void> {
    throw new Error("Password changes are available in production.");
  }
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await this.api.call('/auth/password', 'PATCH', { currentPassword, newPassword });
  }
  async readDisplayName(accountId: string): Promise<AccountDisplayName> {
    const profile = await this.api.call<AccountDisplayName & { accountId: string }>('/auth/display-name');
    if (profile.accountId !== accountId) throw new Error('Your signed-in account changed. Reload and retry.');
    return profile;
  }
  writeDisplayName(accountId: string, name: string, importOnly = false): Promise<AccountDisplayName> {
    return this.api.call('/auth/display-name', 'PATCH', { accountId, name, importOnly });
  }
}

export class LocalRepository implements Repository {
  constructor(private readonly api: LocalApi) {}
  private planningPath(projectId: string): string {
    return `/projects/${encodeURIComponent(projectId)}/planning`;
  }
  readonly planning: ProjectPlanning = {
    read: projectId => this.api.call(this.planningPath(projectId)),
    milestones: projectId => this.api.call(this.planningPath(projectId) + '/milestones'),
    saveMilestone: (projectId, value, id) => this.api.call(
      this.planningPath(projectId) + '/milestones' + (id ? '/' + encodeURIComponent(id) : ''), id ? 'PATCH' : 'POST', value),
    link: (projectId, storyId, milestoneId) => this.api.call(
      `/projects/${encodeURIComponent(projectId)}/items/${encodeURIComponent(storyId)}`, 'PATCH', { milestone_id: milestoneId }),
    preview: (projectId, version) => this.api.call(this.planningPath(projectId) + '/preview', 'POST', { version }),
    cancel: (projectId, token) => this.api.call(this.planningPath(projectId) + '/preview/' + encodeURIComponent(token), 'DELETE'),
    resolve: (projectId, token, signal) =>
      this.api.call(this.planningPath(projectId) + '/resolve/' + encodeURIComponent(token), 'POST', undefined, signal),
    cancelRecovery: (projectId, token) => this.api.call(this.planningPath(projectId) + '/resolve/' + encodeURIComponent(token), 'DELETE'),
    publish: (projectId, token, notes) => this.api.call(this.planningPath(projectId) + '/publish', 'POST', { token, notes }),
    runCandidateCi: (projectId, token) => this.api.call(this.planningPath(projectId) + '/candidate-ci/' + encodeURIComponent(token), 'POST'),
    commit: (projectId, releaseId) => this.api.call(this.planningPath(projectId) + '/commits/' + encodeURIComponent(releaseId)),
    fixReleaseCi: (projectId, releaseId) => this.api.call(this.planningPath(projectId) + '/ci-fix/' + encodeURIComponent(releaseId), 'POST'),
    recheckReleaseCi: (projectId, releaseId) => this.api.call(this.planningPath(projectId) + '/ci-recheck/' + encodeURIComponent(releaseId), 'POST'),
  };
  setContextStory(itemId: string, contextItemId: string, linked: boolean): Promise<Item> {
    return this.api.call(`/items/${encodeURIComponent(itemId)}/context-stories/${encodeURIComponent(contextItemId)}`,
      linked ? 'PUT' : 'DELETE');
  }
  storyViews(projectId: string): Promise<StoryView[]> {
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/story-views`);
  }
  recordStoryView(projectId: string, itemId: string): Promise<void> {
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/story-views`, 'POST', { item_id: itemId });
  }
  watchWorkspace(_userId: string, changed: () => void, connected: (ready: boolean) => void, noteChanged?: (event: NoteEvent) => void): () => void {
    const stream = new EventSource("/api/events");
    stream.addEventListener("ready", () => connected(true));
    stream.addEventListener("change", changed);
    stream.addEventListener("resync", () => { connected(false); connected(true); });
    stream.addEventListener("note", event => {
      try {
        const note = JSON.parse((event as MessageEvent).data) as NoteEvent;
        if (noteChanged) noteChanged(note); else changed();
      } catch { connected(false); connected(true); }
    });
    stream.onerror = () => connected(false);
    return () => stream.close();
  }
  watchItems(projectId: string, changed: () => void, connected: (ready: boolean) => void): () => void {
    const stream = new EventSource(`/api/projects/${encodeURIComponent(projectId)}/events`);
    stream.addEventListener("ready", () => { connected(true); changed(); });
    stream.addEventListener("change", changed);
    stream.addEventListener("note", changed);
    stream.addEventListener("resync", changed);
    stream.onerror = () => connected(false);
    return () => stream.close();
  }
  editNote(id: string, body: string): Promise<Note> {
    return this.api.call(`/notes/${encodeURIComponent(id)}`, "PATCH", { body: validateName(body, 10000) });
  }
  deleteNote(id: string): Promise<void> {
    return this.api.call(`/notes/${encodeURIComponent(id)}`, "DELETE");
  }
  projects(): Promise<Project[]> {
    return this.api.call("/projects");
  }
  continueOnboarding(id: string, action: SetupAction): Promise<Project> {
    return this.api.call(`/projects/${encodeURIComponent(id)}/onboarding`, 'POST', action);
  }
  async pickProjectFolder(): Promise<string | null> {
    return (await this.api.call<{ path: string | null }>('/project-folder', 'POST', {})).path;
  }
  createProject(name: string, _ownerId: string, location?: ProjectLocation): Promise<Project> {
    return this.api.call("/projects", "POST", { name: validateName(name, 80), ...(location ? { location } : {}) });
  }
  renameProject(id: string, name: string): Promise<Project> {
    return this.api.call(`/projects/${encodeURIComponent(id)}`, "PATCH", {
      name: validateName(name, 80),
    });
  }
  deleteProject(id: string): Promise<void | { cleanupHeaders: string[] } | null> {
    return this.api.call(`/projects/${encodeURIComponent(id)}`, "DELETE");
  }
  items(projectId: string): Promise<Item[]> {
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/items`);
  }
  saveItem(projectId: string, draft: ItemDraft, id?: string): Promise<Item> {
    return this.api.call(
      `/projects/${encodeURIComponent(projectId)}/items${id ? "/" + encodeURIComponent(id) : ""}`,
      id ? "PATCH" : "POST",
      {
        ...validateItem(draft),
        ...(!id && draft.context_story_ids?.length ? { context_story_ids: draft.context_story_ids } : {}),
        ...(!id && draft.codex_model ? { codex_model: draft.codex_model } : {}),
        ...(!id && draft.milestone_id ? { milestone_id: draft.milestone_id } : {}),
      },
    );
  }
  archiveItem(id: string, archived: boolean): Promise<Item> {
    return this.api.call(`/items/${encodeURIComponent(id)}/archive`, "PATCH", {
      archived,
    });
  }
  deleteItem(id: string): Promise<void> {
    return this.api.call(`/items/${encodeURIComponent(id)}`, 'DELETE');
  }
  notes(itemId: string): Promise<Note[]> {
    return this.api.call(`/items/${encodeURIComponent(itemId)}/notes`);
  }
  activity(itemId: string): Promise<Activity[]> {
    return this.api.call(`/items/${encodeURIComponent(itemId)}/activity`);
  }
  deleteActivity(itemId: string, id: string): Promise<void> {
    return this.api.call(`/items/${encodeURIComponent(itemId)}/activity/${encodeURIComponent(id)}`, "DELETE");
  }
  addNote(itemId: string, body: string): Promise<Note> {
    return this.api.call(`/items/${encodeURIComponent(itemId)}/notes`, "POST", {
      body: validateName(body, 10000),
    });
  }
  addNoteWithImages(itemId: string, body: string, images: NoteImageUpload[]): Promise<Note> {
    return this.api.call(`/items/${encodeURIComponent(itemId)}/notes`, 'POST', { body, images });
  }
  uploadCardImages(projectId: string, itemId: string | undefined, images: NoteImageUpload[], signal?: AbortSignal): Promise<CardImage[]> {
    return this.api.call(`/projects/${encodeURIComponent(projectId)}/images`, 'POST', { item_id: itemId, images }, signal);
  }
}
