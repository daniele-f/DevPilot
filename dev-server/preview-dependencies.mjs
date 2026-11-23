import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './card-worktrees.mjs';

function isDependencyLink(modules) {
  try {
    return lstatSync(modules).isSymbolicLink();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}

function requireIgnored(folder, path) {
  try {
    git(folder, 'check-ignore', '--', path);
  } catch (error) {
    throw new Error(`Preview dependencies cannot use a non-ignored or unverified Git path: ${path}. ${error.message}`, { cause: error });
  }
}

export function prepareDependencyDirectory(folder) {
  if (git(folder, 'ls-files', '-z', '--', ':(icase)node_modules')) {
    throw new Error('Preview dependencies cannot replace tracked paths under node_modules.');
  }
  const modules = join(folder, 'node_modules');
  const marker = 'node_modules/.devpilot-dependencies';
  if (!isDependencyLink(modules)) {
    requireIgnored(folder, marker);
    return;
  }

  // Git rejects paths beneath symlinks. Move the link aside so Git can
  // evaluate the path as a directory, and restore it if recovery is blocked.
  const staging = mkdtempSync(join(folder, '.devpilot-preview-'));
  const stagedLink = join(staging, 'node_modules');
  try {
    renameSync(modules, stagedLink);
    try {
      requireIgnored(folder, 'node_modules/');
      requireIgnored(folder, marker);
      unlinkSync(stagedLink);
    } catch (error) {
      try {
        if (lstatSync(modules, { throwIfNoEntry: false })) throw new Error('The dependency path was recreated.');
        renameSync(stagedLink, modules);
      } catch (restoreError) {
        throw new Error(`Could not restore the shared dependency link. The original link is at ${stagedLink}. ${restoreError.message}`, { cause: error });
      }
      throw error;
    }
  } finally {
    // An unsuccessful restore can leave the original link here for recovery.
    try { rmdirSync(staging); } catch (error) { if (error.code !== 'ENOTEMPTY') throw error; }
  }
}

export function dependencyPlan(folder) {
  const modules = join(folder, 'node_modules');
  if (isDependencyLink(modules)) throw new Error('Preview dependencies must be private. Start the preview again to recover the shared node_modules link.');
  const hash = createHash('sha256');
  for (const name of ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', '.npmrc']) {
    hash.update(name);
    try { hash.update(readFileSync(join(folder, name))); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const signature = hash.digest('hex');
  let installed = ''; try { installed = readFileSync(join(modules, '.devpilot-dependencies'), 'utf8'); } catch { /* Not installed by DevPilot yet. */ }
  const locked = existsSync(join(folder, 'package-lock.json')) || existsSync(join(folder, 'npm-shrinkwrap.json'));
  return { signature, install: installed !== signature, args: [locked ? 'ci' : 'install', ...(locked ? [] : ['--no-package-lock']), '--prefer-offline', '--no-audit', '--no-fund'] };
}
export function recordDependencies(folder, signature) {
  if (dependencyPlan(folder).signature !== signature) throw new Error('Dependency files changed during installation. Start the preview again.');
  writeFileSync(join(folder, 'node_modules', '.devpilot-dependencies'), signature);
}
