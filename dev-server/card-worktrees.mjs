import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync, readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail } from './workspace.mjs';

// Arguments are never interpreted by a shell. Hooks must not run implicitly as
// part of DevPilot's preparation/merge operations.
// Nested card worktrees can put tracked attachment paths beyond Windows MAX_PATH.
export function git(cwd, ...args) {
  try {
    return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.longpaths=true', ...args], {
      cwd, encoding: 'utf8', windowsHide: true, timeout: 30000,
      maxBuffer: 4_000_000, stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (error) {
    fail(409, `Git: ${String(error.stderr || error.message).trim().slice(0, 2000)}`);
  }
}

export class CardWorktrees {
  create(folder, itemId, projectId) {
    if (![itemId, projectId].every(id => /^[a-zA-Z0-9-]+$/.test(id))) fail(400, 'Invalid card or project identifier.');
    const root = realpathSync(git(folder, 'rev-parse', '--show-toplevel'));
    if (realpathSync(folder) !== root) fail(400, 'Choose the Git repository root as the project folder.');
    const target_branch = git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD');
    const common = git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    const exclude = join(common, 'info', 'exclude');
    mkdirSync(join(common, 'info'), { recursive: true });
    let ignores = ''; try { ignores = readFileSync(exclude, 'utf8'); } catch { /* New repository. */ }
    if (!ignores.split(/\r?\n/).includes('/.local/devpilot-worktrees/')) appendFileSync(exclude, '\n/.local/devpilot-worktrees/\n');
    const parent = join(root, '.local', 'devpilot-worktrees', projectId);
    mkdirSync(parent, { recursive: true });
    const branch = `devpilot/${projectId}/${itemId}`;
    const path = join(parent, itemId);
    git(root, 'worktree', 'add', '-b', branch, path, 'HEAD');
    return { root, path: realpathSync(path), branch, target_branch, merge_mode: 'managed', status: 'working', review_head: null, review_base: null };
  }
  validate(card) {
    if (git(card.path, 'symbolic-ref', '--quiet', '--short', 'HEAD') !== card.branch)
      fail(409, 'The card worktree branch changed. Restore its original branch before continuing.');
    if (git(card.root, 'rev-parse', '--path-format=absolute', '--git-common-dir') !== git(card.path, 'rev-parse', '--path-format=absolute', '--git-common-dir'))
      fail(409, 'The card worktree no longer belongs to this repository.');
    return card;
  }
  target(card, requireClean = true) {
    this.validate(card);
    if (git(card.root, 'symbolic-ref', '--quiet', '--short', 'HEAD') !== card.target_branch)
      fail(409, 'The target branch changed. Restore the original target branch before preparing or merging.');
    if (requireClean && git(card.root, 'status', '--porcelain')) fail(409, 'The target folder has uncommitted work. Commit or stash it before merging.');
    return git(card.root, 'rev-parse', 'HEAD');
  }
  prepare(card) {
    // Preparation reads only committed HEAD; main's index and working files
    // are untouched. Only the final merge needs a clean target checkout.
    const base = this.target(card, false);
    // Never guess how to resolve a Git conflict. The user or a subsequent card
    // run resolves and stages it, then prepares a fresh version for testing.
    if (git(card.path, 'diff', '--name-only', '--diff-filter=U')) fail(409, 'Resolve and stage the conflicts in this card worktree, then prepare again and retest.');
    git(card.path, 'add', '--all');
    const merging = (() => { try { return git(card.path, 'rev-parse', '--verify', 'MERGE_HEAD'); } catch { return ''; } })();
    if (merging || git(card.path, 'diff', '--cached', '--name-only')) {
      git(card.path, '-c', 'user.name=DevPilot', '-c', 'user.email=devpilot@local.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'Prepare card result for user testing');
    }
    try {
      git(card.path, '-c', 'user.name=DevPilot', '-c', 'user.email=devpilot@local.invalid', '-c', 'commit.gpgsign=false', 'merge', '--no-edit', base);
    } catch (error) {
      fail(409, `Merge preparation stopped; work is preserved at ${card.path}. Resolve conflicts, prepare again, then test and approve the new result. ${error.message}`);
    }
    return { ...card, status: 'prepared', review_head: git(card.path, 'rev-parse', 'HEAD'), review_base: base };
  }
  merge(card, approval) {
    if (approval.approved !== true || !card.review_head || approval.head !== card.review_head || approval.base !== card.review_base)
      fail(409, 'Explicit approval of a prepared and tested version is required.');
    const base = this.target(card);
    if (base !== card.review_base || git(card.path, 'rev-parse', 'HEAD') !== card.review_head || git(card.path, 'status', '--porcelain'))
      fail(409, 'The tested source or target changed. Prepare again, retest and approve the new result.');
    // Fast-forward only: no unseen conflict resolution or merge result can be
    // introduced after the user's test. Git itself protects concurrent writers.
    git(card.root, 'merge', '--ff-only', card.review_head);
    return { ...card, status: 'merged' };
  }
}
