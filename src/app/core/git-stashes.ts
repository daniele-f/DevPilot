export interface StashWorktree {
  path: string;
  branch: string | null;
  head: string;
}

export interface StashEntry {
  hash: string;
  subject: string;
  date: string;
}

export interface StashList {
  entries: StashEntry[];
  worktrees: StashWorktree[];
}

export interface StashClient {
  list(projectId: string): Promise<StashList>;
  inspect(projectId: string, hash: string): Promise<{ patch: string }>;
  create(projectId: string, worktree: StashWorktree, includeUntracked: boolean, message: string): Promise<unknown>;
  apply(projectId: string, worktree: StashWorktree, hash: string): Promise<unknown>;
}

export function parseStashWorktree(value: unknown): StashWorktree | undefined {
  if (!value || typeof value !== 'object' || !('path' in value) || !('head' in value) || !('branch' in value)) return;
  const { path, head, branch } = value;
  if (typeof path === 'string' && typeof head === 'string' && (typeof branch === 'string' || branch === null))
    return { path, head, branch };
  return;
}
