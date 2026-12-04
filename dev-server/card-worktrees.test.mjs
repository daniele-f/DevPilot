import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { CardWorktrees } from './card-worktrees.mjs';

const story = { title: 'Update feature', card_number: 10000002 };
const changedPaths = (service, card, item = {}) => service.fileChanges(card, item)?.map(file => file.path) ?? null;

test('changed paths cover live work without including project or ignored files', t => {
  const { root, git, service, create } = fixture(t), card = create('changes');
  const run = (...args) => execFileSync('git', args, { cwd: card.path, encoding: 'utf8' }).trim();
  assert.deepEqual(changedPaths(service, card), []);
  writeFileSync(join(card.path, '.gitignore'), 'ignored.txt\n');
  writeFileSync(join(card.path, 'committed.txt'), 'committed');
  run('add', '.'); run('commit', '-m', 'story work');
  writeFileSync(join(root, 'project.txt'), 'unrelated');
  git('add', '.'); git('commit', '-m', 'project advanced');
  run('merge', '--no-edit', 'main');
  writeFileSync(join(card.path, 'staged.txt'), 'staged'); run('add', 'staged.txt');
  rmSync(join(card.path, 'app.txt'));
  writeFileSync(join(card.path, 'untracked space.txt'), 'untracked');
  writeFileSync(join(card.path, 'ignored.txt'), 'ignored');
  const index = run('diff', '--cached');
  assert.deepEqual(service.fileChanges(card, {}), [
    { path: '.gitignore', status: 'A' }, { path: 'app.txt', status: 'D' }, { path: 'committed.txt', status: 'A' },
    { path: 'staged.txt', status: 'A' }, { path: 'untracked space.txt', status: 'A' },
  ]);
  assert.match(service.filePatch(card, {}, 'untracked space.txt'), /^\+untracked$/m);
  assert.match(service.filePatch(card, {}, 'staged.txt'), /^\+staged$/m);
  assert.match(service.filePatch(card, {}, 'app.txt'), /^-base$/m);
  assert.throws(() => service.filePatch(card, {}, 'ignored.txt'), /not found/i);
  assert.throws(() => service.filePatch(card, {}, '../base.txt'), /not found/i);
  assert.throws(() => service.filePatch(card, {}, '*.txt'), /not found/i);
  assert.equal(run('diff', '--cached'), index);
});

test('changed paths use saved review and acceptance even after later edits', t => {
  const { service, create } = fixture(t), card = create('review');
  writeFileSync(join(card.path, 'reviewed.txt'), 'reviewed');
  const prepared = service.prepare(card, story);
  writeFileSync(join(card.path, 'later.txt'), 'not reviewed');
  assert.deepEqual(changedPaths(service, prepared), ['reviewed.txt']);
  const accepted = {
    status: 'done', accepted_root: card.root, accepted_head: prepared.review_head, accepted_review_base: prepared.review_base,
  };
  assert.deepEqual(changedPaths(service, null, accepted), ['reviewed.txt']);
  writeFileSync(join(card.path, 'reviewed.txt'), 'after testing');
  assert.match(service.filePatch(prepared, {}, 'reviewed.txt'), /^\+reviewed$/m);
  assert.match(service.filePatch(null, accepted, 'reviewed.txt'), /^\+reviewed$/m);
  assert.throws(() => service.filePatch(prepared, {}, 'later.txt'), /not found/i);
  assert.equal(changedPaths(service, null), null);
});

test('changed paths in a fork exclude the inherited dirty snapshot', t => {
  const { service, create } = fixture(t), source = create('source-changes');
  writeFileSync(join(source.path, 'inherited.txt'), 'source change');
  const fork = service.fork(source, 'fork-changes', 'project', true);
  assert.deepEqual(changedPaths(service, fork), []);
  writeFileSync(join(fork.path, 'inherited.txt'), 'edited by fork');
  assert.deepEqual(changedPaths(service, fork), ['inherited.txt']);
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'dp-worktrees-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  git('init', '-b', 'main'); git('config', 'core.autocrlf', 'false'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
  writeFileSync(join(root, 'app.txt'), 'base\n'); git('add', '.'); git('commit', '-m', 'base');
  const service = new CardWorktrees();
  return { root, git, service, create: id => service.create(root, id, 'project') };
}

test('fork options compare progress with branch creation and ask only for committed progress plus dirty work', t => {
  const { service, create, git } = fixture(t), source = create('options');
  const run = (...args) => execFileSync('git', args, { cwd: source.path, encoding: 'utf8', windowsHide: true }).trim();
  assert.equal(source.creation_head, run('rev-parse', 'HEAD'));
  const options = () => service.forkOptions(source);
  assert.equal(options().has_commits, false); assert.equal(options().ask, false);
  writeFileSync(join(source.path, 'app.txt'), 'unfinished');
  assert.equal(options().has_uncommitted, true); assert.equal(options().include_uncommitted, true); assert.equal(options().ask, false);
  run('add', '.'); run('commit', '-m', 'progress');
  assert.equal(options().has_commits, true); assert.equal(options().has_uncommitted, false);
  assert.equal(options().ask, false); assert.equal(options().include_uncommitted, false);
  writeFileSync(join(source.path, 'untracked.txt'), 'new work');
  assert.equal(options().ask, true); assert.equal(options().include_uncommitted, true);
  const inherited = service.fork(source, 'inherited', 'project', true);
  assert.equal(service.forkOptions(inherited).has_commits, false);
  assert.equal(service.forkOptions(inherited).ask, false);
  const legacy = { ...source, creation_head: null };
  assert.equal(service.forkOptions(legacy).creation_head, source.creation_head);
  git('commit', '--allow-empty', '-m', 'project advanced');
  assert.equal(service.forkOptions(legacy).creation_head, source.creation_head);
  run('reflog', 'expire', '--expire=all', source.branch);
  assert.equal(service.forkOptions(legacy).ask, true, 'missing legacy baseline defaults to offering a choice');
});

test('forks choose committed or current code and preserve source HEAD, index and files', t => {
  const { service, create } = fixture(t), source = create('source');
  const run = (...args) => execFileSync('git', args, { cwd: source.path, encoding: 'utf8', windowsHide: true }).trim();
  writeFileSync(join(source.path, 'committed.txt'), 'source commit'); run('add', '.'); run('commit', '-m', 'source');
  writeFileSync(join(source.path, 'app.txt'), 'staged'); run('add', '.');
  writeFileSync(join(source.path, 'app.txt'), 'unstaged');
  rmSync(join(source.path, 'committed.txt'));
  writeFileSync(join(source.path, 'new.bin'), Buffer.from([0, 255, 4]));
  writeFileSync(join(source.path, '.gitignore'), 'staged.secret\nignored.txt\n');
  writeFileSync(join(source.path, 'staged.secret'), 'explicitly staged'); run('add', '--force', 'staged.secret');
  writeFileSync(join(source.path, 'ignored.txt'), 'ignored');
  const before = [run('rev-parse', 'HEAD'), run('status', '--porcelain'), run('diff', '--cached')];
  const committed = service.fork(source, 'committed', 'project', false);
  assert.equal(readFileSync(join(committed.path, 'app.txt'), 'utf8'), 'base\n');
  assert.equal(readFileSync(join(committed.path, 'committed.txt'), 'utf8'), 'source commit');
  assert.equal(existsSync(join(committed.path, 'new.bin')), false);
  const current = service.fork(source, 'current', 'project', true);
  assert.equal(readFileSync(join(current.path, 'app.txt'), 'utf8'), 'unstaged');
  assert.equal(existsSync(join(current.path, 'committed.txt')), false);
  assert.deepEqual(readFileSync(join(current.path, 'new.bin')), Buffer.from([0, 255, 4]));
  assert.equal(readFileSync(join(current.path, 'staged.secret'), 'utf8'), 'explicitly staged');
  assert.equal(existsSync(join(current.path, 'ignored.txt')), false);
  assert.deepEqual([run('rev-parse', 'HEAD'), run('status', '--porcelain'), run('diff', '--cached')], before);
});

test('forks can prepare and merge into the source worktree without changing project HEAD', t => {
  const { service, create, git } = fixture(t), source = create('source');
  const fork = service.fork(source, 'fork', 'project', false);
  const projectHead = git('rev-parse', 'HEAD');
  writeFileSync(join(fork.path, 'fork.txt'), 'fork');
  git('-C', source.path, 'commit', '--allow-empty', '-m', 'Advance source story');
  const prepared = service.prepare({ ...fork, target_path: source.path, target_branch: source.branch }, { ...story, forked_from_number: 10000001 });
  assert.equal(git('show', '-s', '--format=%B', prepared.review_head),
    'Merge source story #10000001 into “Update feature”\n\nDevPilot card #10000002');
  service.merge(prepared, { approved: true, head: prepared.review_head, base: prepared.review_base });
  assert.equal(readFileSync(join(source.path, 'fork.txt'), 'utf8'), 'fork');
  assert.equal(git('rev-parse', 'HEAD'), projectHead);
});

test('failed creation never removes an existing branch or workspace', t => {
  const { service, create, root, git } = fixture(t), existing = create('existing');
  writeFileSync(join(existing.path, 'keep.txt'), 'uncommitted work');
  assert.throws(() => create('existing'), /already exists/);
  assert.equal(readFileSync(join(existing.path, 'keep.txt'), 'utf8'), 'uncommitted work');
  assert.ok(git('rev-parse', '--verify', existing.branch));
  assert.throws(() => service.create(root, 'invalid', 'project', 'missing-commit'), /Git/);
  assert.equal(git('for-each-ref', '--format=%(refname)', 'refs/heads/devpilot/project/invalid'), '');
});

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
  assert.throws(() => service.prepare(card, story), /conflict/i);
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
  const prepared = service.prepare(card, story);
  assert.equal(git('rev-parse', 'HEAD'), prepared.review_base);
  assert.equal(git('show', '-s', '--format=%B', prepared.review_head),
    'Update feature\n\nDevPilot card #10000002');
  assert.throws(() => service.merge(prepared, {}), /approval/i);
  writeFileSync(join(card.path, 'feature.txt'), 'changed after testing\n');
  assert.throws(() => service.merge(prepared, { approved: true, head: prepared.review_head, base: prepared.review_base }), /changed|prepare/i);
  const tested = service.prepare(card, story);
  service.merge(tested, { approved: true, head: tested.review_head, base: tested.review_base });
  assert.equal(readFileSync(join(root, 'feature.txt'), 'utf8'), 'changed after testing\n');
});

test('new target commits invalidate approval and preparation integrates them for retesting', t => {
  const { root, git, service, create } = fixture(t), card = create('card-a');
  writeFileSync(join(card.path, 'feature.txt'), 'feature\n');
  const prepared = service.prepare(card, story);
  writeFileSync(join(root, 'other.txt'), 'other\n'); git('add', '.'); git('commit', '-m', 'other');
  assert.throws(() => service.merge(prepared, { approved: true, head: prepared.review_head, base: prepared.review_base }), /changed|prepare/i);
  const next = service.prepare(card, story);
  assert.equal(readFileSync(join(card.path, 'other.txt'), 'utf8'), 'other\n');
  assert.notEqual(next.review_base, prepared.review_base);
});

test('conflicts preserve work in the card and dirty target work is never overwritten', t => {
  const { root, git, service, create } = fixture(t), card = create('card-a');
  writeFileSync(join(card.path, 'app.txt'), 'card\n');
  writeFileSync(join(root, 'app.txt'), 'main\n'); git('add', '.'); git('commit', '-m', 'main');
  assert.throws(() => service.prepare(card, story), /conflict/i);
  assert.match(readFileSync(join(card.path, 'app.txt'), 'utf8'), /<<<<<<<|card/);
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'main\n');
  writeFileSync(join(card.path, 'app.txt'), 'resolved\n');
  execFileSync('git', ['add', 'app.txt'], { cwd: card.path, windowsHide: true });
  const resolved = service.prepare(card, story);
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
  const prepared = service.prepare(card, story);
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
  assert.throws(() => service.prepare(card, story), /conflict/i);
  rmSync(join(card.path, 'nested'), { recursive: true });
  const backup = service.backupConflicts(card);
  const manifest = JSON.parse(readFileSync(join(backup.path, 'manifest.json'), 'utf8'));
  assert.ok(manifest.entries.some(e => e.file === 'nested/deleted.txt' && e.deleted));
});


test('backup failure preserves conflict work instead of claiming a usable snapshot', t => {
  const { root, git, service, create } = fixture(t), card = create('backup-failure');
  writeFileSync(join(card.path, 'app.txt'), 'card');
  writeFileSync(join(root, 'app.txt'), 'target'); git('add', '.'); git('commit', '-m', 'target');
  assert.throws(() => service.prepare(card, story), /conflict/i);
  const before = readFileSync(join(card.path, 'app.txt'));
  writeFileSync(join(root, '.local', 'conflict-backups'), 'blocked by file');
  assert.throws(() => service.backupConflicts(card));
  assert.deepEqual(readFileSync(join(card.path, 'app.txt')), before);
  assert.deepEqual(service.conflicts(card), ['app.txt']);
});
