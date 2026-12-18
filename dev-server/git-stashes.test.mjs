import { connectBoard } from './fixtures/connected-board.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { git } from './card-worktrees.mjs';
import { checkCheckout } from './project-integration.mjs';
import { previewIntegrationRequest } from './preview-guard.mjs';
import { startLocalServer } from './server.mjs';

test('project stashes are shared, but create and apply affect only the selected worktree', async t => {
  const scratch = mkdtempSync(join(tmpdir(), 'devpilot-stashes-'));
  const main = join(scratch, 'main'), linked = join(scratch, 'linked'), unrelated = join(scratch, 'unrelated');
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  for (const path of [main, unrelated]) {
    mkdirSync(path);
    git(path, 'init', '-b', 'main');
  }
  git(main, 'config', 'user.name', 'DevPilot Test');
  git(main, 'config', 'user.email', 'test@example.test');
  git(main, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(main, 'tracked.txt'), 'original\n');
  git(main, 'add', '.');
  git(main, 'commit', '-m', 'Initial commit');
  git(main, 'worktree', 'add', '-b', 'other', linked);
  const server = await startLocalServer({ databasePath: ':memory:', port: 0 });
  t.after(() => server.close());
  const headers = { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1', Connection: 'close' };
  const call = (path, method = 'GET', body) => fetch(server.url + '/api' + path, { method, headers, body: JSON.stringify(body) });
  const login = await call('/auth/login', 'POST', { username: 'dev', password: 'dev' });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  const project = await (await call('/projects', 'POST', { name: 'Stashes' })).json();
  await connectBoard(call, project);
  const projectPath = '/projects/' + project.id;
  assert.equal((await call(projectPath + '/codex', 'PUT', { cwd: main })).status, 200);
  const stashPath = projectPath + '/git-stashes';
  const list = async () => {
    const response = await call(stashPath);
    assert.equal(response.status, 200);
    return response.json();
  };
  const initial = await list();
  assert.deepEqual(initial.entries, []);
  const source = initial.worktrees.find(tree => tree.branch === 'other');
  const target = initial.worktrees.find(tree => tree.branch === 'main');
  assert.ok(source && target);
  writeFileSync(join(linked, 'tracked.txt'), 'saved in linked\n');
  git(linked, 'add', 'tracked.txt');
  writeFileSync(join(linked, 'new.txt'), 'untracked content  \n');
  writeFileSync(join(main, 'keep.txt'), 'not part of either stash\n');
  assert.throws(() => checkCheckout(linked, source.head, source.head), error => {
    assert.deepEqual(error.stashWorktree, source);
    return error.status === 409;
  });
  const create = (worktree, includeUntracked) =>
    call(stashPath, 'POST', { worktree, includeUntracked, message: 'A saved change' });
  assert.equal((await create({ ...source, path: unrelated }, true)).status, 409);
  assert.equal((await create({ ...source, head: '0'.repeat(40) }, true)).status, 409);
  const moved = join(scratch, 'moved');
  renameSync(linked, moved);
  try {
    symlinkSync(main, linked, process.platform === 'win32' ? 'junction' : 'dir');
    assert.equal((await create({ ...source, path: target.path }, true)).status, 409);
    assert.ok(existsSync(join(main, 'keep.txt')), 'a stale registration must not stash a different worktree');
  } finally {
    if (existsSync(linked)) unlinkSync(linked);
    renameSync(moved, linked);
  }
  assert.equal((await create(source, false)).status, 200);
  assert.ok(existsSync(join(linked, 'new.txt')));
  const tracked = (await list()).entries[0];
  assert.match(tracked.subject, /A saved change/);
  assert.equal((await create(source, false)).status, 409);
  assert.equal((await create(source, true)).status, 200);
  assert.equal(existsSync(join(linked, 'new.txt')), false);
  assert.ok(existsSync(join(main, 'keep.txt')));
  const { entries } = await list();
  assert.equal(entries.length, 2);
  assert.equal(entries[1].hash, tracked.hash);
  const inspect = async hash => (await (await call(stashPath + '/' + hash)).json()).files.map(file => file.patch).join('');
  assert.match(await inspect(tracked.hash), /saved in linked/);
  assert.doesNotMatch(await inspect(tracked.hash), /new\.txt/);
  assert.match(await inspect(entries[0].hash), /\+untracked content  \r?\n$/);
  writeFileSync(join(linked, 'tracked.txt'), 'tracked in mixed stash\n');
  writeFileSync(join(linked, 'new file.txt'), 'untracked in mixed stash\n');
  assert.equal((await create(source, true)).status, 200);
  const mixed = (await list()).entries[0];
  const { files } = await (await call(stashPath + '/' + mixed.hash)).json();
  assert.deepEqual(files.map(({ path, status }) => ({ path, status })), [
    { path: 'new file.txt', status: 'A' }, { path: 'tracked.txt', status: 'M' },
  ]);
  assert.match(files[0].patch, /\+untracked in mixed stash/);
  assert.match(files[1].patch, /\+tracked in mixed stash/);
  assert.doesNotMatch(files[1].patch, /new file\.txt/);
  assert.equal((await call(stashPath + '/' + target.head)).status, 404);
  const apply = (entry, worktree) => call(stashPath + '/' + entry.hash + '/apply', 'POST', { worktree });
  assert.equal((await apply(entries[0], target)).status, 200);
  assert.ok(existsSync(join(main, 'new.txt')));
  assert.equal(existsSync(join(linked, 'new.txt')), false);
  assert.equal((await apply(tracked, target)).status, 200);
  assert.match(git(main, 'diff', 'HEAD', '--', 'tracked.txt'), /saved in linked/);
  assert.equal(git(linked, 'status', '--porcelain'), '');
  writeFileSync(join(linked, 'tracked.txt'), 'overlapping change\n');
  git(linked, 'commit', '-am', 'Conflicting commit');
  const changedSource = (await list()).worktrees.find(tree => tree.branch === 'other');
  const conflict = await apply(tracked, changedSource);
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).message, /conflict.*other/i);
  assert.equal(git(linked, 'diff', '--name-only', '--diff-filter=U'), 'tracked.txt');
  assert.deepEqual((await list()).entries, [mixed, ...entries]);
});

test('previews cannot access live repository stashes', () => {
  const path = '/api/projects/a/git-stashes';
  for (const suffix of ['', '/' + 'a'.repeat(40), '/' + 'a'.repeat(40) + '/apply'])
    assert.equal(previewIntegrationRequest(path + suffix), true);
});
