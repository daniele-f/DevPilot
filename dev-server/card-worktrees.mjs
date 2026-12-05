import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync, readFileSync, appendFileSync, copyFileSync, writeFileSync, lstatSync, readlinkSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail } from './workspace.mjs';

// Arguments are never interpreted by a shell. Hooks must not run implicitly as
// part of DevPilot's preparation/merge operations.
// Nested card worktrees can put tracked attachment paths beyond Windows MAX_PATH.
export function gitOutput(cwd, ...args) {
  return readGit(cwd, args);
}

function readGit(cwd, args, allowDifferences = false) {
  try {
    return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.longpaths=true', ...args], {
      cwd, encoding: 'utf8', windowsHide: true, timeout: 30000,
      maxBuffer: 4_000_000, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (allowDifferences && error.status === 1 && !error.stderr) return error.stdout;
    fail(409, `Git: ${String(error.stderr || error.message).trim().slice(0, 2000)}`);
  }
}

export function git(cwd, ...args) {
  const output = gitOutput(cwd, ...args);
  return output.endsWith('\0') ? output : output.trim();
}

export const acceptedRef = itemId => 'refs/devpilot/accepted/' + itemId;
const paths = output => output.split('\0').filter(Boolean);
const diffOptions = ['--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=dirty'];
const diffArgs = ['--no-optional-locks', '--literal-pathspecs', 'diff', ...diffOptions];
function rangeChanges(cwd, range, pathspec) {
  const fields = paths(git(cwd, ...diffArgs, '--name-status', '-z', ...range, '--', ...pathspec));
  const result = [];
  for (let i = 0; i + 1 < fields.length; i += 2) result.push({ path: fields[i + 1], status: fields[i] });
  return result;
}

function creationHead(card) {
  return card.creation_head || git(card.path, 'reflog', 'show', '--format=%H',
    '--grep-reflog=^branch: Created from ', `refs/heads/${card.branch}`).split('\n').filter(Boolean).at(-1) || null;
}

export function stashWorktreeIdentity(path) {
  const branch = git(path, 'rev-parse', '--symbolic-full-name', 'HEAD');
  return { path: realpathSync(path), branch: branch.startsWith('refs/heads/') ? branch.slice(11) : null,
    head: git(path, 'rev-parse', 'HEAD') };
}

export function dirtyMergeWorktree(path, message) {
  const error = new Error(message);
  error.status = 409;
  error.stashWorktree = stashWorktreeIdentity(path);
  throw error;
}

export class CardWorktrees {
  fileComparison(card, item) {
    if (item.status === 'done' && item.accepted_head && item.accepted_review_base && item.accepted_root)
      return { cwd: item.accepted_root, range: [item.accepted_review_base, item.accepted_head] };
    if (!card) return null;
    if (card.review_base && card.review_head) return { cwd: card.root, range: [card.review_base, card.review_head] };
    if (card.fork_snapshot_unknown) return null;
    this.validate(card);
    let base = card.fork_snapshot_tree;
    if (!base) {
      const creation = creationHead(card);
      if (!creation) return null;
      const shared = git(card.path, 'merge-base', 'HEAD', this.target(card, false));
      // A fork can start ahead of its target. Never attribute work that was
      // already present at branch creation to the new story.
      base = git(card.path, 'merge-base', creation, shared) === creation ? shared : creation;
    }
    return { cwd: card.path, range: [base], live: true };
  }
  comparisonFiles({ cwd, range, live }, pathspec = []) {
    if (!live) return rangeChanges(cwd, range, pathspec);
    const files = new Map();
    for (const path of paths(git(cwd, '--no-optional-locks', '--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '-z', '--', ...pathspec))) {
      if (!path.endsWith('/')) files.set(path, { status: 'A', path, untracked: true });
    }
    // Prefer the net change. The index and working-tree entries also catch
    // cases where one set of edits cancels out the other.
    for (const args of [[], ['--cached', ...range], range]) {
      for (const file of rangeChanges(cwd, args, pathspec)) files.set(file.path, file);
    }
    return [...files.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  }
  fileChanges(card, item) {
    const comparison = this.fileComparison(card, item);
    return comparison ? this.comparisonFiles(comparison).map(({ path, status }) => ({ path, status })) : null;
  }
  filePatch(card, item, path, full = false) {
    if (!path || path.includes('\0')) fail(400, 'Invalid file path.');
    if (isAbsolute(path) || path.split('/').some(part => !part || part === '.' || part === '..') ||
      (process.platform === 'win32' && /[\\:]/.test(path))) fail(404, 'Changed file not found.');
    const comparison = this.fileComparison(card, item);
    const file = comparison && this.comparisonFiles(comparison, [path]).find(file => file.path === path);
    if (!file) fail(404, 'Changed file not found.');
    const { cwd, range, live } = comparison;
    const context = full ? '-U10000000' : '-U3';
    if (file.untracked) {
      const location = join(cwd, path);
      const parent = relative(realpathSync(cwd), realpathSync(dirname(location)));
      const stat = lstatSync(location);
      if (parent === '..' || parent.startsWith('../') || parent.startsWith('..\\') || isAbsolute(parent) ||
        (!stat.isFile() && !stat.isSymbolicLink())) fail(404, 'Changed file not found.');
      return readGit(cwd, ['diff', '--no-index', ...diffOptions, context, '--', '/dev/null', './' + path], true);
    }
    const patch = args => readGit(cwd, [...diffArgs, context, ...args, '--', path]);
    return patch(range) || (live ? patch(['--cached', ...range]) || patch([]) : '');
  }
  forkOptions(source) {
    this.validate(source);
    const source_head = git(source.path, 'rev-parse', 'HEAD');
    // Older worktrees predate creation_head. Use the branch's creation record,
    // never a merge-base that can move when its parent branch advances.
    const creation_head = creationHead(source);
    const has_commits = !creation_head || Number(git(source.path, 'rev-list', '--count', `${creation_head}..${source_head}`)) > 0;
    const has_uncommitted = !!git(source.path, '--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal');
    return { creation_head, source_head, has_commits, has_uncommitted,
      ask: has_commits && has_uncommitted, include_uncommitted: has_uncommitted };
  }
  conflicts(card) {
    return git(card.path, 'diff', '--name-only', '--diff-filter=U', '-z').split('\0').filter(Boolean);
  }
  backupConflicts(card) {
    this.validate(card);
    const conflicts = this.conflicts(card);
    if (!conflicts.length) fail(409, 'This card has no merge conflicts to resolve.');
    const common = git(card.root, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    const exclude = join(common, 'info', 'exclude');
    mkdirSync(dirname(exclude), { recursive: true });
    let ignores = ''; try { ignores = readFileSync(exclude, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!ignores.split(/\r?\n/).includes('/.local/conflict-backups/')) appendFileSync(exclude, '\n/.local/conflict-backups/\n');
    const path = join(card.root, '.local', 'conflict-backups', randomUUID());
    mkdirSync(join(path, 'git'), { recursive: true });
    const files = [...new Set([
      ...git(card.path, 'diff', '--name-only', '-z', 'HEAD').split('\0'),
      ...git(card.path, 'ls-files', '--others', '--exclude-standard', '-z').split('\0'),
    ].filter(Boolean))];
    const entries = [];
    for (const file of files) {
      const source = join(card.path, file), destination = join(path, 'files', file);
      let ancestor = dirname(source);
      for (;;) {
        try { ancestor = realpathSync(ancestor); break; } catch (error) {
          if (error.code !== 'ENOENT' || dirname(ancestor) === ancestor) throw error;
          ancestor = dirname(ancestor);
        }
      }
      const parent = relative(realpathSync(card.path), ancestor);
      if (parent === '..' || parent.startsWith('..\\') || parent.startsWith('../') || isAbsolute(parent))
        fail(409, 'Cannot back up a file outside the card worktree.');
      let stat;
      try { stat = lstatSync(source); } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        entries.push({ file, deleted: true }); continue;
      }
      if (stat.isSymbolicLink()) { entries.push({ file, symlink: readlinkSync(source) }); continue; }
      if (!stat.isFile()) fail(409, 'Cannot back up a changed directory or submodule automatically.');
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(source, destination);
      entries.push({ file, mode: stat.mode });
    }
    for (const name of ['index', 'MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE', 'AUTO_MERGE']) {
      const source = git(card.path, 'rev-parse', '--path-format=absolute', '--git-path', name);
      try { copyFileSync(source, join(path, 'git', name)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    writeFileSync(join(path, 'manifest.json'), JSON.stringify({ worktree: card.path, branch: card.branch,
      head: git(card.path, 'rev-parse', 'HEAD'), merge_head: git(card.path, 'rev-parse', 'MERGE_HEAD'), conflicts, entries }, null, 2));
    return { path, conflicts };
  }
  fork(source, itemId, projectId, includeUncommitted) {
    this.validate(source);
    if (this.conflicts(source).length) fail(409, 'Resolve source merge conflicts before forking.');
    const head = git(source.path, 'rev-parse', 'HEAD');
    let tree;
    if (includeUncommitted) {
      if (git(source.path, 'ls-files', '--stage').split('\n').some(line => line.startsWith('160000 ')))
        fail(409, 'Use committed code only for repositories containing submodules.');
      const scratch = mkdtempSync(join(tmpdir(), 'devpilot-fork-'));
      try {
        const snapshot = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.longpaths=true', ...args], {
          cwd: source.path, env: { ...process.env, GIT_INDEX_FILE: join(scratch, 'index') },
          encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 4_000_000, stdio: ['ignore', 'pipe', 'pipe'],
        }).trim();
        snapshot('read-tree', head);
        snapshot('add', '--all');
        // An explicitly staged new file may match .gitignore. Preserve it as
        // tracked work without bringing ordinary ignored files into the fork.
        const tracked = git(source.path, 'ls-files', '--cached', '-z').split('\0').filter(file => {
          if (!file) return false;
          try { lstatSync(join(source.path, file)); return true; }
          catch (error) { if (error.code === 'ENOENT') return false; throw error; }
        });
        if (tracked.length) {
          const paths = join(scratch, 'paths');
          writeFileSync(paths, tracked.join('\0') + '\0');
          snapshot('--literal-pathspecs', 'add', '--force', `--pathspec-from-file=${paths}`, '--pathspec-file-nul');
        }
        tree = snapshot('write-tree');
      } finally { rmSync(scratch, { recursive: true, force: true }); }
    }
    const card = this.create(source.root, itemId, projectId, head);
    try {
      if (tree) git(card.path, 'restore', '--source', tree, '--staged', '--worktree', '--', '.');
      return { ...card, fork_snapshot_tree: tree ?? null };
    } catch (error) { this.remove(card); throw error; }
  }
  remove(card) {
    this.validate(card);
    git(card.root, 'worktree', 'remove', '--force', card.path);
    git(card.root, 'branch', '-D', card.branch);
  }
  create(folder, itemId, projectId, startPoint) {
    if (![itemId, projectId].every(id => /^[a-zA-Z0-9-]+$/.test(id))) fail(400, 'Invalid card or project identifier.');
    const root = realpathSync(git(folder, 'rev-parse', '--show-toplevel'));
    if (realpathSync(folder) !== root) fail(400, 'Choose the Git repository root as the project folder.');
    const main = git(root, 'for-each-ref', '--format=%(refname)', 'refs/heads/main');
    const target_branch = main === 'refs/heads/main' ? 'main' : git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD');
    const common = git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    const exclude = join(common, 'info', 'exclude');
    mkdirSync(join(common, 'info'), { recursive: true });
    let ignores = ''; try { ignores = readFileSync(exclude, 'utf8'); } catch { /* New repository. */ }
    if (!ignores.split(/\r?\n/).includes('/.local/devpilot-worktrees/')) appendFileSync(exclude, '\n/.local/devpilot-worktrees/\n');
    const parent = join(root, '.local', 'devpilot-worktrees', projectId);
    mkdirSync(parent, { recursive: true });
    const branch = `devpilot/${projectId}/${itemId}`;
    const path = join(parent, itemId);
    if (git(root, 'for-each-ref', '--format=%(refname)', `refs/heads/${branch}`)) fail(409, 'This card branch already exists.');
    try { lstatSync(path); fail(409, 'This card worktree path already exists.'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    try { git(root, 'worktree', 'add', '-b', branch, path, startPoint ?? `refs/heads/${target_branch}`); }
    catch (error) {
      // A checkout failure can leave a newly created branch registered. Never
      // delete pre-existing work: both branch and path were absent above.
      try { git(root, 'worktree', 'remove', '--force', path); } catch { /* Git may already have rolled back registration. */ }
      if (git(root, 'for-each-ref', '--format=%(refname)', `refs/heads/${branch}`)) git(root, 'branch', '-D', branch);
      throw error;
    }
    return { root, path: realpathSync(path), branch, target_branch, creation_head: git(path, 'rev-parse', 'HEAD'), merge_mode: 'managed', status: 'working', review_head: null, review_base: null };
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
    if (!card.target_path && !requireClean)
      return git(card.root, 'rev-parse', '--verify', `refs/heads/${card.target_branch}`);
    const target = card.target_path || card.root;
    if (git(target, 'rev-parse', '--path-format=absolute', '--git-common-dir') !== git(card.root, 'rev-parse', '--path-format=absolute', '--git-common-dir'))
      fail(409, 'The merge destination no longer belongs to this repository.');
    if (git(target, 'symbolic-ref', '--quiet', '--short', 'HEAD') !== card.target_branch)
      fail(409, 'The target branch changed. Restore the original target branch before preparing or merging.');
    if (requireClean && git(target, 'status', '--porcelain', '--untracked-files=normal'))
      dirtyMergeWorktree(target, 'The merge destination has uncommitted changes. Commit or stash them before merging.');
    return git(target, 'rev-parse', 'HEAD');
  }
  prepare(card, { title, card_number, forked_from_number }, base = this.target(card, false), migrationParent = null, legacyParent = null) {
    this.validate(card);
    // Never guess how to resolve a Git conflict. The user or a subsequent card
    // run resolves and stages it, then prepares a fresh version for testing.
    if (git(card.path, 'diff', '--name-only', '--diff-filter=U')) fail(409, 'Resolve and stage the conflicts in this card worktree, then prepare again and retest.');
    git(card.path, 'add', '--all');
    const merging = (() => { try { return git(card.path, 'rev-parse', '--verify', 'MERGE_HEAD'); } catch { return ''; } })();
    const storyTitle = title.replace(/[\s\0]+/g, ' ').trim() || 'Update card';
    const targetLabel = card.target_path ? `source story #${forked_from_number}` : card.target_branch;
    const mergeLabel = head => head === migrationParent ? 'prepared release checkpoint'
      : head === legacyParent ? 'previously accepted work' : targetLabel;
    const body = `DevPilot card #${card_number}`;
    if (merging || git(card.path, 'diff', '--cached', '--name-only')) {
      const subject = merging ? `Resolve ${mergeLabel(merging)} merge conflicts for “${storyTitle}”` : storyTitle;
      git(card.path, '-c', 'user.name=DevPilot', '-c', 'user.email=devpilot@local.invalid', '-c', 'commit.gpgsign=false', 'commit', '--cleanup=whitespace', '-m', `${subject}\n\n${body}`);
    }
    try {
      for (const head of [base, legacyParent, migrationParent].filter(Boolean))
        git(card.path, '-c', 'user.name=DevPilot', '-c', 'user.email=devpilot@local.invalid', '-c', 'commit.gpgsign=false',
          'merge', '--no-edit', '--no-log', '--no-overwrite-ignore', '-m', `Merge ${mergeLabel(head)} into “${storyTitle}”\n\n${body}`, head);
    } catch (error) {
      fail(409, `Merge preparation stopped; work is preserved at ${card.path}. Resolve conflicts, prepare again, then test and approve the new result. ${error.message}`);
    }
    return { ...card, status: 'prepared', review_head: git(card.path, 'rev-parse', 'HEAD'), review_base: base };
  }
  verifyApproval(card, approval, base) {
    if (approval.approved !== true || !card.review_head || approval.head !== card.review_head || approval.base !== card.review_base)
      fail(409, 'Explicit approval of a prepared and tested version is required.');
    this.validate(card);
    if ((base ?? this.target(card)) !== card.review_base || git(card.path, 'rev-parse', 'HEAD') !== card.review_head)
      fail(409, 'The tested source or target changed. Prepare again, retest and approve the new result.');
    if (git(card.path, 'status', '--porcelain', '--untracked-files=normal'))
      dirtyMergeWorktree(card.path, 'The tested source or target changed. The source worktree has uncommitted changes. Commit or stash them, then prepare and test again.');
  }
  merge(card, approval) {
    this.verifyApproval(card, approval);
    // Fast-forward only: no unseen conflict resolution or merge result can be
    // introduced after the user's test. Git itself protects concurrent writers.
    git(card.target_path || card.root, 'merge', '--ff-only', card.review_head);
    return { ...card, status: 'merged' };
  }
}
