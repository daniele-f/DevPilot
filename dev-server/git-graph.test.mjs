import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmdirSync, rmSync } from 'node:fs';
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
  const projectPath = '/projects/' + project.id;
  const graphPath = projectPath + '/git-graph';
  const graph = async () => {
    const response = await request(graphPath);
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
  commit('Initial commit');
  run('switch', '-c', branch);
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
  assert.ok(capped.commits.some(commit => commit.subject === 'Local commit 101'));
});
