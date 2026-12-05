import { InjectionToken } from '@angular/core';
import { FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js';

export interface GitHubRepositoryChoice {
  id: number;
  fullName: string;
  defaultBranch: string;
}

export interface GitHubConnection {
  fullName: string;
  baseBranch: string;
}

type CallbackAction =
  | { action: 'setup'; state: string; installationId: string; requested: boolean }
  | { action: 'authorize'; state: string; code: string };

export type GitHubAction = CallbackAction
  | { action: 'start'; existing: boolean }
  | { action: 'branches'; repositoryId: number }
  | { action: 'connect'; repositoryId: number; branch: string }
  | { action: 'status' | 'disconnect' | 'cancel' };

export interface GitHubResult {
  status?: 'connected' | 'disconnected' | 'reconnect' | 'unverified' | 'unconfigured';
  connection?: GitHubConnection | null;
  repositories?: GitHubRepositoryChoice[];
  branches?: string[];
  url?: string;
  requested?: boolean;
}

export interface ProjectGitHubClient {
  invoke(projectId: string, action: GitHubAction): Promise<GitHubResult>;
  navigate(url: string, projectId: string, userId: string): void;
  returningProject(userId: string): string | null;
  takeCallback(projectId: string, userId: string): CallbackAction | null;
}

export const PROJECT_GITHUB = new InjectionToken<ProjectGitHubClient>('Hosted GitHub project connection');
const returnKey = 'devpilot-github-return';

interface GitHubReturn { projectId: string; userId: string; action: CallbackAction; }

export function captureGitHubReturn(): GitHubReturn | null {
  const url = new URL(location.href);
  let callback: GitHubReturn | null = null;
  if (url.pathname === '/github/setup' || url.pathname === '/github/callback') {
    try {
      const saved = JSON.parse(sessionStorage.getItem(returnKey) ?? 'null');
      sessionStorage.removeItem(returnKey);
      if (typeof saved?.projectId === 'string' && typeof saved.userId === 'string') {
        const state = url.searchParams.get('state') ?? '';
        const action: CallbackAction = url.pathname === '/github/setup'
          ? {
            action: 'setup', state, installationId: url.searchParams.get('installation_id') ?? '',
            requested: url.searchParams.get('setup_action') === 'request',
          }
          : { action: 'authorize', state, code: url.searchParams.get('code') ?? '' };
        callback = { projectId: saved.projectId, userId: saved.userId, action };
      }
    } catch { /* Without the initiating tab, do not process the callback. */ }
    // Hide callback parameters before Supabase Auth inspects the URL for its own redirects.
    history.replaceState(history.state, '', '/');
  }
  return callback;
}

export function createProjectGitHubClient(client: SupabaseClient, callback: GitHubReturn | null): ProjectGitHubClient {
  return {
    async invoke(projectId, action) {
      const { data, error } = await client.functions.invoke<GitHubResult>('project-github', {
        body: { projectId, ...action },
      });
      if (error instanceof FunctionsHttpError) {
        const failure = await error.context.json().catch(() => null);
        if (typeof failure?.error === 'string') throw new Error(failure.error);
      }
      if (error || !data) throw new Error('GitHub connection settings are unavailable. Try again.');
      return data;
    },
    returningProject(userId) {
      return callback?.userId === userId ? callback.projectId : null;
    },
    takeCallback(projectId, userId) {
      if (callback?.projectId !== projectId || callback.userId !== userId) return null;
      const action = callback.action;
      callback = null;
      return action;
    },
    navigate(target, projectId, userId) {
      const destination = new URL(target);
      if (destination.origin !== 'https://github.com' || destination.username || destination.password
          || !/^(?:\/login\/oauth\/authorize|\/apps\/[a-z0-9-]+\/installations\/new)$/.test(destination.pathname))
        throw new Error('GitHub did not return a valid connection link.');
      try { sessionStorage.setItem(returnKey, JSON.stringify({ projectId, userId })); }
      catch { throw new Error('Allow session storage for DevPilot before connecting GitHub.'); }
      location.assign(destination.href);
    },
  };
}
