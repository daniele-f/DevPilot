import { connectBoard } from './fixtures/connected-board.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { git } from './card-worktrees.mjs';
import { startLocalServer } from './server.mjs';

test('local Git graph reports project history, card labels, and checkout states', async t => {
  const scratch = mkdtempSync(join(tmpdir(), 'devpilot-git-graph-'));
  const checkout = join(scratch, 'checkout');
  const plain = join(scratch, 'plain');
  mkdirSync(checkout);
  mkdirSync(plain);
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const server = await startLocalServer({ databasePath: ':memory:', port: 0 });
  t.after(() => server.close());
  const headers = { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1', Connection: 'close' };
  const request = (path, method = 'GET', body) => fetch(server.url + '/api' + path, {
    method, headers, body: JSON.stringify(body),
  });
  const login = await request('/auth/login', 'POST', { username: 'dev', password: 'dev' });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  const project = await (await request('/projects', 'POST', { name: 'Graph' })).json();
  await connectBoard(request, project);
  const projectPath = '/projects/' + project.id;
  const graphPath = projectPath + '/git-graph';
  const graph = async (query = '') => {
    const response = await request(graphPath + query);
    assert.equal(response.status, 200);
    return response.json();
  };
  const configure = async cwd => assert.equal((await request(projectPath + '/codex', 'PUT', { cwd })).status, 200);
  assert.equal((await fetch(server.url + '/api' + graphPath, { headers: { 'X-DevPilot-Local': '1' } })).status, 401);
  assert.equal((await request('/projects/unknown/git-graph')).status, 404);
  assert.equal((await graph()).state, 'missing');
  await configure(plain);
  assert.equal((await graph()).state, 'invalid');
  rmdirSync(plain);
  assert.equal((await graph()).state, 'missing');

  const run = (...args) => git(checkout, ...args);
  run('init', '-b', 'main');
  run('config', 'user.name', 'DevPilot Test');
  run('config', 'user.email', 'git-graph@example.test');
  run('config', 'commit.gpgsign', 'false');
  await configure(checkout);
  assert.equal((await graph()).state, 'empty');

  const itemResponse = await request(projectPath + '/items', 'POST', {
    title: 'Unpushed card', description: '', type: 'feature', priority: 'medium', status: 'in_progress',
  });
  assert.equal(itemResponse.status, 200);
  const item = await itemResponse.json();
  const branch = `devpilot/${project.id}/${item.id}`;
  const commit = subject => run('commit', '--allow-empty', '-m', subject);
  writeFileSync(join(checkout, 'log sample.txt'), 'History sample');
  run('add', 'log sample.txt');
  commit('Initial commit');
  run('switch', '-c', branch);
  writeFileSync(join(checkout, 'merged file.txt'), 'On the card branch');
  run('add', 'merged file.txt');
  commit('Card commit included in merge');
  run('switch', 'main');
  run('merge', '--no-ff', '-m', 'Merge card', branch);
  run('switch', '-c', 'devpilot/other-project/unrelated');
  commit('Unrelated work');
  run('switch', branch);
  commit('Unpushed follow-up');
  const cardHead = run('rev-parse', 'HEAD');
  run('switch', 'main');
  run('tag', 'main');

  const history = await graph();
  assert.equal(history.state, 'ready');
  assert.equal(history.hasMore, false);
  assert.equal(history.currentBranch, 'main');
  assert.ok(history.references.some(ref => ref.kind === 'tag' && ref.name === 'main'));
  const root = history.commits.find(commit => commit.subject === 'Initial commit');
  assert.equal(root.author, 'DevPilot Test');
  assert.deepEqual(root.changedPaths, ['log sample.txt']);
  assert.deepEqual(history.commits.find(commit => commit.subject === 'Merge card').changedPaths, ['merged file.txt']);
  assert.deepEqual(history.commits.find(commit => commit.hash === cardHead).changedPaths, []);
  assert.deepEqual((await graph('?commit=' + root.hash)).files, [{ status: 'A', path: 'log sample.txt' }]);
  const filePatch = async (hash, file) => (await graph('?' + new URLSearchParams({ commit: hash, file }))).patch;
  assert.match(await filePatch(root.hash, 'log sample.txt'), /^\+History sample$/m);
  const merge = history.commits.find(commit => commit.subject === 'Merge card');
  assert.match(await filePatch(merge.hash, 'merged file.txt'), /^\+On the card branch$/m);
  assert.equal(await filePatch(merge.hash, '*.txt'), '');
  assert.deepEqual((await graph('?path=log%20sample.txt')).commits.map(commit => commit.hash), [root.hash]);
  assert.equal((await graph('?author=Nobody')).commits.length, 0);
  assert.ok(!(await graph('?ref=tag/main')).commits.some(commit => commit.hash === cardHead));
  assert.deepEqual(history.commits.find(commit => commit.hash === cardHead)?.labels, [
    { name: branch, cardNumber: item.card_number, title: item.title, base: false },
  ]);
  assert.equal(history.commits.find(commit => commit.subject === 'Merge card')?.parents.length, 2);
  assert.equal(history.commits.find(commit => commit.subject === 'Merge card')?.labels[0].name, 'main');
  assert.ok(history.commits.some(commit => commit.subject === 'Unpushed follow-up' && cardHead.startsWith(commit.shortHash)));
  assert.ok(!history.commits.some(commit => commit.subject === 'Unrelated work'));
  assert.equal(run('rev-parse', 'HEAD'), history.commits.find(commit => commit.subject === 'Merge card')?.hash);

  const batch = [];
  for (let count = 1; count <= 101; count++) {
    const subject = 'Local commit ' + count;
    batch.push('commit refs/heads/main', 'committer DevPilot Test <git-graph@example.test> 1700000000 +0000',
      'data ' + subject.length, subject, ...(count === 1 ? ['from refs/heads/main^0'] : []), '');
  }
  execFileSync('git', ['fast-import', '--quiet'], { cwd: checkout, input: batch.join('\n') + '\n' });
  const capped = await graph();
  assert.equal(capped.commits.length, 100);
  assert.equal(capped.hasMore, true);
  const newest = capped.commits.find(commit => commit.subject === 'Local commit 101');
  assert.equal(Date.parse(newest?.committedAt), 1700000000 * 1000);
  assert.equal(capped.nextPage?.offset, 100);
  const query = '?' + new URLSearchParams(capped.nextPage);
  const older = await graph(query);
  assert.equal(older.hasMore, false);
  assert.equal(older.nextPage, null);
  const commits = [...capped.commits, ...older.commits];
  assert.equal(new Set(commits.map(commit => commit.hash)).size, commits.length);
  assert.equal(commits.length, 101 + history.commits.length);
  assert.deepEqual(older.commits.find(commit => commit.subject === 'Initial commit').changedPaths, ['log sample.txt']);
  assert.equal((await request(graphPath + '?offset=100')).status, 400);
  commit('New commit after loading history');
  assert.equal((await request(graphPath + query)).status, 409);
  const contextPath = 'context.txt';
  const lines = Array.from({ length: 25 }, (_, i) => 'Line ' + (i + 1));
  writeFileSync(join(checkout, contextPath), lines.join('\n') + '\n');
  run('add', contextPath);
  commit('Add context fixture');
  lines[12] = 'Changed middle';
  writeFileSync(join(checkout, contextPath), lines.join('\n') + '\n');
  run('add', contextPath);
  commit('Change the middle line');
  const hash = run('rev-parse', 'HEAD');
  assert.doesNotMatch(await filePatch(hash, contextPath), /^ Line (1|25)$/m);
  const full = await graph('?' + new URLSearchParams({ commit: hash, file: contextPath, context: 'full' }));
  assert.match(full.patch, /^ Line 1$/m);
  assert.match(full.patch, /^ Line 25$/m);
  assert.match(full.patch, /^-Line 13\n\+Changed middle$/m);
});
