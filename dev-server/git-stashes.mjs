import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { git, gitOutput, stashWorktreeIdentity } from './card-worktrees.mjs';
import { repositoryKey } from './project-integration.mjs';
import { fail } from './workspace.mjs';

const hashPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function entries(root) {
  const fields = git(root, 'stash', 'list', '-z', '--format=%H%x00%gs%x00%ct').split('\0');
  const list = [];
  for (let i = 0; i + 2 < fields.length; i += 3)
    list.push({ hash: fields[i], subject: fields[i + 1], date: new Date(Number(fields[i + 2]) * 1000).toISOString() });
  return list;
}

function worktrees(root) {
  return git(root, 'worktree', 'list', '--porcelain', '-z').split('\0\0').flatMap(record => {
    const [location, ...fields] = record.split('\0');
    const head = fields.find(field => field.startsWith('HEAD '))?.slice(5);
    if (!location.startsWith('worktree ') || !head || !hashPattern.test(head) || /^0+$/.test(head)) return [];
    try {
      const registered = resolve(location.slice(9));
      const path = realpathSync(registered);
      if (process.platform === 'win32' ? path.toLowerCase() !== registered.toLowerCase() : path !== registered) return [];
      return [{ path, head,
        branch: fields.find(field => field.startsWith('branch refs/heads/'))?.slice(18) ?? null }];
    } catch { return []; } // Stale registration or a temporarily unavailable checkout.
  });
}

function inspectStash(root, hash) {
  const args = ['stash', 'show', '--include-untracked', '--no-renames', '--no-ext-diff',
    '--no-textconv', '--no-color', '--submodule=short'];
  // Use Git's NUL-delimited paths, not the quoted paths in patch headers.
  // With the same options and no rename pairing, both outputs use the same file order.
  const fields = gitOutput(root, ...args, '--name-status', '-z', hash, '--').split('\0');
  fields.pop();
  const patch = gitOutput(root, ...args, '--patch', hash, '--');
  const patches = patch ? patch.split(/(?=^diff --git )/m) : [];
  if (fields.length !== patches.length * 2 || patches.some(part => !part.startsWith('diff --git ')))
    return { files: [], fallbackPatch: patch };
  return { files: patches.map((patch, index) => ({ status: fields[index * 2], path: fields[index * 2 + 1], patch })) };
}

export function projectStashes(folder, method, hash, action, value, assertIdle) {
  if (!folder) fail(409, 'Set the project’s local Git folder before managing stashes.');
  const root = realpathSync(git(folder, 'rev-parse', '--show-toplevel'));
  if (method === 'GET' && !hash) return { entries: entries(root), worktrees: worktrees(root) };
  if (hash && (!hashPattern.test(hash) || !entries(root).some(entry => entry.hash === hash)))
    fail(404, 'This stash is no longer in the repository’s stash list. Refresh and try again.');
  if (method === 'GET') return inspectStash(root, hash);

  const requested = value?.worktree;
  const target = requested && worktrees(root).find(tree => tree.path === requested.path &&
    tree.branch === requested.branch && tree.head === requested.head);
  const current = target && stashWorktreeIdentity(target.path);
  if (!current || current.path !== target.path || current.branch !== target.branch || current.head !== target.head ||
    repositoryKey(root) !== repositoryKey(target.path))
    fail(409, 'The selected worktree has changed or is no longer in this repository. Refresh and select it again.');
  assertIdle(target.path);
  if (action === 'apply') {
    try { git(target.path, 'stash', 'apply', hash); }
    catch (error) {
      const conflicted = git(target.path, 'ls-files', '-u', '-z');
      fail(409, conflicted
        ? `Stash conflicts in ${target.branch ?? 'detached HEAD'} at ${target.path}. Resolve the conflicts there. The stash was kept.`
        : `Git could not fully apply the stash in ${target.path}. The stash was kept. ${error.message}`);
    }
    return { worktree: target };
  }

  const { includeUntracked = false, message = '' } = value;
  if (typeof includeUntracked !== 'boolean' || typeof message !== 'string' || /[\0\r\n]/.test(message) || message.length > 200)
    fail(400, 'Use a single-line stash message of at most 200 characters.');
  const before = entries(root);
  git(target.path, 'stash', 'push', ...(includeUntracked ? ['--include-untracked'] : []),
    ...(message.trim() ? ['--message', message.trim()] : []), '--');
  const after = entries(root);
  if (after.length === before.length && after[0]?.hash === before[0]?.hash)
    fail(409, includeUntracked ? 'There are no stashable changes in this worktree.'
      : 'There are no tracked changes to stash. Include untracked files to save those too.');
  return { worktree: target };
}
