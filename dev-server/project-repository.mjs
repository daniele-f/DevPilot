import { lstatSync, realpathSync, readdirSync } from 'node:fs';
import { cp, mkdir, mkdtemp, realpath } from 'node:fs/promises';
import { dirname, join, relative, isAbsolute, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { git } from './card-worktrees.mjs';
import { fail } from './workspace.mjs';

export function containsFolder(parent, path) {
  const part = relative(parent, path);
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep);
}

export function gitMarker(root) {
  try { return !!lstatSync(join(root, '.git')); }
  catch (error) {
    if (error.code === 'ENOENT') return false;
    fail(409, 'Cannot inspect the project folder. Check its permissions.');
  }
}

function inspect(root) {
  if (!gitMarker(root)) return 'none';
  if (realpathSync(git(root, 'rev-parse', '--show-toplevel')) !== root) return 'unavailable';
  if (git(root, 'rev-parse', '--revs-only', 'HEAD^{commit}')) return 'ready';
  // Only initialize an unborn local branch, never a linked worktree or a missing ref in an existing history.
  if (!lstatSync(join(root, '.git')).isDirectory() ||
      !git(root, 'symbolic-ref', 'HEAD').startsWith('refs/heads/') ||
      git(root, 'for-each-ref', '--format=%(refname)')) return 'unavailable';
  return 'empty';
}

export function repositoryState(root, saved) {
  if (!root) fail(409, 'Choose a project folder in General first.');
  const entries = readdirSync(root);
  if (['HEAD', 'objects', 'refs'].every(entry => entries.includes(entry)))
    fail(409, 'Choose a working folder instead of a bare Git repository.');
  let status;
  try { status = inspect(root); } catch { status = 'unavailable'; }
  return { cwd: root, status, mode: saved ?? (status === 'none' ? 'direct' : 'git'),
    saved: !!saved, hasFiles: entries.some(name => name !== '.git') };
}

export function setupGit(root, state) {
  if (state.status === 'ready') return;
  if (state.status === 'unavailable') fail(409, 'Check the local Git installation and repository first.');
  if (state.status === 'none') git(root, 'init', '-b', 'main');
  if (state.hasFiles) return;
  const ref = git(root, 'symbolic-ref', 'HEAD');
  if (!ref.startsWith('refs/heads/')) fail(409, 'Choose a local Git branch first.');
  // Build an empty tree from EOF, never from the user’s index or working files.
  const tree = git(root, 'mktree');
  const commit = git(root, '-c', 'user.name=DevPilot', '-c', 'user.email=devpilot@local.invalid',
    '-c', 'commit.gpgsign=false', 'commit-tree', tree, '-m', 'Initialize empty project');
  git(root, 'update-ref', ref, commit, '0'.repeat(commit.length));
}

export async function backupProject(db, root, runId) {
  const file = db.prepare('pragma database_list').get().file;
  const parent = await realpath(file ? dirname(file) : tmpdir());
  const entries = readdirSync(root);
  if (containsFolder(root, parent) || ['HEAD', 'objects', 'refs'].every(entry => entries.includes(entry)))
    fail(409, 'Cannot safely back up this folder. Choose a working folder separate from DevPilot backup storage and Git metadata.');
  const base = join(parent, 'project-backups');
  await mkdir(base, { recursive: true, mode: 0o700 });
  if (await realpath(base) !== base) fail(409, 'The backup directory must not be a link.');
  const destination = await mkdtemp(join(base, runId + '-'));
  try {
    await cp(root, destination, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true,
      filter: path => path !== join(root, '.git') && path !== join(root, '.local', 'devpilot-worktrees') });
  } catch {
    fail(409, 'Backup failed. Check free space and read permissions. Codex did not start.');
  }
  return destination;
}
