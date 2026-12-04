import { createHash } from 'node:crypto';
import { git } from './card-worktrees.mjs';
import { ancestor, mainRef } from './project-integration.mjs';
import { fail } from './workspace.mjs';

export function githubRepository(remote) {
  const path = /^git@github\.com:([^?#]+)$/i.exec(remote)?.[1] ??
    /^(?:https:\/\/(?:[^/@]+@)?github\.com|ssh:\/\/git@(?:github\.com|ssh\.github\.com:443))\/([^?#]+)$/i.exec(remote)?.[1];
  const name = path?.replace(/\.git\/?$/i, '').replace(/\/$/, '');
  return /^[\w-]+\/[\w.-]+$/.test(name ?? '') && !name.endsWith('/.') && !name.endsWith('/..') ? name : null;
}

function destination(root) {
  if (!git(root, 'remote').split('\n').includes('origin')) return null;
  const urls = git(root, 'remote', 'get-url', '--push', '--all', 'origin').split('\n');
  if (urls.length !== 1 || !urls[0]) fail(409, 'Set a single push destination for origin before publishing.');
  const [url] = urls;
  return { url, key: createHash('sha256').update(url).digest('hex') };
}

function remoteGit(root, message, ...args) {
  try { return git(root, '-c', 'credential.interactive=false', '-c', 'protocol.ext.allow=never', ...args); }
  catch { fail(409, message); }
}

function tip(root, url) {
  const result = remoteGit(root, 'Could not read origin/main. Check your Git connection and credentials, then retry.',
    'ls-remote', '--refs', '--', url, mainRef);
  return result ? result.split('\t')[0] : null;
}

export function readReleaseRemote(root) {
  const remote = destination(root);
  return remote ? { key: remote.key, head: tip(root, remote.url), github: githubRepository(remote.url) } : null;
}

function contains(root, head, commit) {
  try { return ancestor(root, commit, head); } catch { return false; }
}

export function verifyReleaseRemote(root, remote, candidate) {
  const current = readReleaseRemote(root);
  if (current?.key !== remote?.key || current?.head !== remote?.head ||
      (current?.github ?? null) !== (remote?.github ?? null))
    fail(409, 'Origin/main or its push destination changed. Refresh and review the release before publishing.');
  if (candidate) verifyReleaseAncestry(root, remote, candidate);
}

export function verifyReleaseAncestry(root, remote, candidate) {
  if (remote?.head && !contains(root, candidate, remote.head))
    fail(409, 'Fetch and merge origin/main into local main, then prepare and review a new release.');
}

export function remoteReleaseApplied(root, remote, candidate) {
  const current = destination(root);
  if (!current || current.key !== remote.key) return false;
  const head = tip(root, current.url);
  if (!head || head === remote.head) return false;
  if (head === candidate) return true;
  // The push may have succeeded before a process interruption and a later
  // commit may already be on the remote. Fetch objects without moving local main.
  try { git(root, 'cat-file', '-e', `${head}^{commit}`); }
  catch {
    remoteGit(root, 'Could not verify the previous publication on origin/main. Check the Git connection, then retry.',
      'fetch', '--no-tags', '--no-write-fetch-head', '--', current.url, mainRef);
  }
  return contains(root, head, candidate);
}

export function pushRelease(root, remote, candidate) {
  const current = destination(root);
  if (!current || current.key !== remote.key)
    fail(409, 'The origin push destination changed. Refresh and review the release before publishing.');
  verifyReleaseAncestry(root, remote, candidate);
  remoteGit(root, 'Could not push the reviewed release to origin/main. Check Git credentials, branch protection, or remote changes, then retry.',
    'push', '--no-follow-tags', '--recurse-submodules=no',
    `--force-with-lease=${mainRef}:${remote.head ?? ''}`, '--', current.url, `${candidate}:${mainRef}`);
}

function candidateRef(branch) {
  if (!/^devpilot-ci\/[a-f0-9-]{36}$/.test(branch)) fail(409, 'Invalid release CI branch.');
  return 'refs/heads/' + branch;
}

export function pushReleaseCandidate(root, remote, candidate, branch) {
  const current = destination(root);
  if (!current || current.key !== remote.key || githubRepository(current.url) !== remote.github)
    fail(409, 'The GitHub push destination changed. Refresh the release candidate.');
  const ref = candidateRef(branch);
  remoteGit(root, 'Could not push the temporary CI branch to GitHub. Check Git credentials and branch rules.',
    'push', '--no-follow-tags', '--recurse-submodules=no', `--force-with-lease=${ref}:`,
    '--', current.url, `${candidate}:${ref}`);
}

export function removeReleaseCandidate(root, remote, candidate, branch) {
  const current = destination(root);
  if (!current || current.key !== remote.key) return;
  const ref = candidateRef(branch);
  remoteGit(root, 'Could not remove the temporary CI branch.',
    'push', '--no-follow-tags', '--recurse-submodules=no', `--force-with-lease=${ref}:${candidate}`,
    '--', current.url, `:${ref}`);
}
