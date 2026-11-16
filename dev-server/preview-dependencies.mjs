import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function dependencyPlan(folder) {
  const modules = join(folder, 'node_modules');
  try {
    if (lstatSync(modules).isSymbolicLink()) throw new Error('Preview dependencies must be private. Remove the shared node_modules link or junction before starting.');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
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
