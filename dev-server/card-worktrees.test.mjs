import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { CardWorktrees } from './card-worktrees.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'dp-worktrees-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  git('init', '-b', 'main'); git('config', 'core.autocrlf', 'false'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
  writeFileSync(join(root, 'app.txt'), 'base\n'); git('add', '.'); git('commit', '-m', 'base');
  const service = new CardWorktrees();
  return { root, git, service, create: id => service.create(root, id, 'project') };
}

test('cards get distinct branches/worktrees and never copy dirty main changes', t => {
  const { root, service, create } = fixture(t);
  writeFileSync(join(root, 'app.txt'), 'local work\n');
  const a = create('card-a'), b = create('card-b');
  assert.notEqual(a.path, b.path); assert.notEqual(a.branch, b.branch);
  assert.equal(readFileSync(join(a.path, 'app.txt'), 'utf8'), 'base\n');
  writeFileSync(join(a.path, 'app.txt'), 'card a\n');
  assert.equal(readFileSync(join(b.path, 'app.txt'), 'utf8'), 'base\n');
  assert.equal(service.validate(a).path, a.path);
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'local work\n');
});

test('conflict recovery snapshots unfinished files, index and merge state without changing them', t => {
  const { root, git, service, create } = fixture(t), card = create('recovery');
  assert.deepEqual(service.conflicts(card), []);
  assert.throws(() => service.backupConflicts(card), /conflict/i);
  writeFileSync(join(card.path, 'app.txt'), 'card\n');
  writeFileSync(join(root, 'app.txt'), 'target\n'); git('add', '.'); git('commit', '-m', 'target');
  assert.throws(() => service.prepare(card), /conflict/i);
  writeFileSync(join(card.path, 'unfinished.bin'), Buffer.from([0, 255, 12]));
  writeFileSync(join(card.path, ' spaced.bin'), 'keep leading whitespace');
  const before = readFileSync(join(card.path, 'app.txt'));
  const backup = service.backupConflicts(card);
  assert.deepEqual(service.conflicts(card), ['app.txt']);
  assert.deepEqual(readFileSync(join(backup.path, 'files', 'app.txt')), before);
  assert.deepEqual(readFileSync(join(backup.path, 'files', 'unfinished.bin')), Buffer.from([0, 255, 12]));
  assert.equal(readFileSync(join(backup.path, 'files', ' spaced.bin'), 'utf8'), 'keep leading whitespace');
  const manifest = JSON.parse(readFileSync(join(backup.path, 'manifest.json'), 'utf8'));
  assert.equal(manifest.head, execFileSync('git', ['rev-parse', 'HEAD'], { cwd: card.path, encoding: 'utf8' }).trim());
  assert.equal(manifest.merge_head, git('rev-parse', 'HEAD'));
  assert.ok(readFileSync(join(backup.path, 'git', 'index')).length);
  assert.match(readFileSync(join(backup.path, 'git', 'MERGE_HEAD'), 'utf8'), /[a-f0-9]{40}/);
  assert.deepEqual(readFileSync(join(card.path, 'app.txt')), before);
  assert.notEqual(service.backupConflicts(card).path, backup.path);
  assert.equal(git('status', '--porcelain'), '', 'backups must not dirty the target checkout');
});

test('Windows worktree checkout supports tracked attachment paths beyond MAX_PATH', { skip: process.platform !== 'win32' }, t => {
  const { root, git, create } = fixture(t);
  git('config', 'core.longpaths', 'false');
  const attachment = join('.codex-attachments', 'a'.repeat(72), 'b'.repeat(64), 'image.png');
  mkdirSync(join(root, '.codex-attachments', 'a'.repeat(72), 'b'.repeat(64)), { recursive: true });
  writeFileSync(join(root, attachment), 'attachment');
  git('-c', 'core.longpaths=true', 'add', '.'); git('-c', 'core.longpaths=true', 'commit', '-m', 'attachment');
  const card = create('12345678-1234-1234-1234-123456789abc');
  assert.ok(join(card.path, attachment).length > 260);
  assert.equal(readFileSync(join(card.path, attachment), 'utf8'), 'attachment');
});

test('prepared result merges only after explicit approval of unchanged source and target', t => {
  const { root, git, service, create } = fixture(t), card = create('card-a');
  writeFileSync(join(card.path, 'feature.txt'), 'feature\n');
  const prepared = service.prepare(card);
  assert.equal(git('rev-parse', 'HEAD'), prepared.review_base);
  assert.throws(() => service.merge(prepared, {}), /approval/i);
  writeFileSync(join(card.path, 'feature.txt'), 'changed after testing\n');
  assert.throws(() => service.merge(prepared, { approved: true, head: prepared.review_head, base: prepared.review_base }), /changed|prepare/i);
  const tested = service.prepare(card);
  service.merge(tested, { approved: true, head: tested.review_head, base: tested.review_base });
  assert.equal(readFileSync(join(root, 'feature.txt'), 'utf8'), 'changed after testing\n');
});

test('new target commits invalidate approval and preparation integrates them for retesting', t => {
  const { root, git, service, create } = fixture(t), card = create('card-a');
  writeFileSync(join(card.path, 'feature.txt'), 'feature\n');
  const prepared = service.prepare(card);
  writeFileSync(join(root, 'other.txt'), 'other\n'); git('add', '.'); git('commit', '-m', 'other');
  assert.throws(() => service.merge(prepared, { approved: true, head: prepared.review_head, base: prepared.review_base }), /changed|prepare/i);
  const next = service.prepare(card);
  assert.equal(readFileSync(join(card.path, 'other.txt'), 'utf8'), 'other\n');
  assert.notEqual(next.review_base, prepared.review_base);
});

test('conflicts preserve work in the card and dirty target work is never overwritten', t => {
  const { root, git, service, create } = fixture(t), card = create('card-a');
  writeFileSync(join(card.path, 'app.txt'), 'card\n');
  writeFileSync(join(root, 'app.txt'), 'main\n'); git('add', '.'); git('commit', '-m', 'main');
  assert.throws(() => service.prepare(card), /conflict/i);
  assert.match(readFileSync(join(card.path, 'app.txt'), 'utf8'), /<<<<<<<|card/);
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'main\n');
  writeFileSync(join(card.path, 'app.txt'), 'resolved\n');
  execFileSync('git', ['add', 'app.txt'], { cwd: card.path, windowsHide: true });
  const resolved = service.prepare(card);
  writeFileSync(join(root, 'local.txt'), 'keep me\n');
  assert.throws(() => service.merge(resolved, { approved: true, head: resolved.review_head, base: resolved.review_base }), /clean|uncommitted/i);
  assert.equal(readFileSync(join(root, 'local.txt'), 'utf8'), 'keep me\n');
});

test('preparation uses committed main HEAD and preserves staged, unstaged and untracked target work', t => {
  const { root, git, service, create } = fixture(t), card = create('card-a');
  writeFileSync(join(root, 'app.txt'), 'staged main work\n'); git('add', 'app.txt');
  writeFileSync(join(root, 'app.txt'), 'unstaged main work\n');
  writeFileSync(join(root, 'local.txt'), 'untracked main work\n');
  const status = git('status', '--porcelain'), staged = git('diff', '--cached');
  writeFileSync(join(card.path, 'feature.txt'), 'feature\n');
  const prepared = service.prepare(card);
  assert.equal(prepared.review_base, git('rev-parse', 'HEAD'));
  assert.equal(readFileSync(join(card.path, 'app.txt'), 'utf8'), 'base\n');
  assert.equal(git('status', '--porcelain'), status);
  assert.equal(git('diff', '--cached'), staged);
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'unstaged main work\n');
  assert.equal(readFileSync(join(root, 'local.txt'), 'utf8'), 'untracked main work\n');
  assert.throws(() => service.merge(prepared, { approved: true, head: prepared.review_head, base: prepared.review_base }), /uncommitted/i);
});


test('recovery preserves deleted paths whose parent directory is gone', t => {
  const { root, git, service, create } = fixture(t);
  mkdirSync(join(root, 'nested')); writeFileSync(join(root, 'nested', 'deleted.txt'), 'saved');
  git('add', '.'); git('commit', '-m', 'nested');
  const card = create('deletions');
  writeFileSync(join(card.path, 'app.txt'), 'card');
  writeFileSync(join(root, 'app.txt'), 'target'); git('add', '.'); git('commit', '-m', 'target');
  assert.throws(() => service.prepare(card), /conflict/i);
  rmSync(join(card.path, 'nested'), { recursive: true });
  const backup = service.backupConflicts(card);
  const manifest = JSON.parse(readFileSync(join(backup.path, 'manifest.json'), 'utf8'));
  assert.ok(manifest.entries.some(e => e.file === 'nested/deleted.txt' && e.deleted));
});


test('backup failure preserves conflict work instead of claiming a usable snapshot', t => {
  const { root, git, service, create } = fixture(t), card = create('backup-failure');
  writeFileSync(join(card.path, 'app.txt'), 'card');
  writeFileSync(join(root, 'app.txt'), 'target'); git('add', '.'); git('commit', '-m', 'target');
  assert.throws(() => service.prepare(card), /conflict/i);
  const before = readFileSync(join(card.path, 'app.txt'));
  writeFileSync(join(root, '.local', 'conflict-backups'), 'blocked by file');
  assert.throws(() => service.backupConflicts(card));
  assert.deepEqual(readFileSync(join(card.path, 'app.txt')), before);
  assert.deepEqual(service.conflicts(card), ['app.txt']);
});
