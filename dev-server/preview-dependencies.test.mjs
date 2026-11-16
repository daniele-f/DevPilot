import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dependencyPlan, recordDependencies } from './preview-dependencies.mjs';

test('preview installs privately and reinstalls when manifest or lock changes', t => {
  const folder = mkdtempSync(join(tmpdir(), 'dp-deps-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, 'package.json'), '{"name":"fixture"}');
  writeFileSync(join(folder, 'package-lock.json'), '{}');
  const first = dependencyPlan(folder);
  assert.equal(first.install, true); assert.equal(first.args[0], 'ci');
  assert.ok(first.args.includes('--prefer-offline'));
  mkdirSync(join(folder, 'node_modules'));
  recordDependencies(folder, first.signature);
  assert.equal(dependencyPlan(folder).install, false);
  writeFileSync(join(folder, 'package-lock.json'), '{"changed":true}');
  assert.equal(dependencyPlan(folder).install, true);
  recordDependencies(folder, dependencyPlan(folder).signature);
  writeFileSync(join(folder, 'package.json'), '{"name":"fixture","changed":true}');
  assert.equal(dependencyPlan(folder).install, true);
});

test('shared dependency junctions are rejected instead of writing through to another card', t => {
  const folder = mkdtempSync(join(tmpdir(), 'dp-deps-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'shared'));
  writeFileSync(join(folder, 'package.json'), '{}');
  symlinkSync(join(folder, 'shared'), join(folder, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => dependencyPlan(folder), /shared|junction|link/i);
});
