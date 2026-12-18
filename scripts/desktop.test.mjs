import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const live = process.env.DEVPILOT_TEST_CHATGPT === '1';
test('desktop runtime isolates and persists its workspace across launches', { timeout: live ? 180000 : 30000 }, async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'devpilot desktop '));
  const runtime = resolve(process.env.DEVPILOT_TEST_RUNTIME || 'src-tauri/runtime');
  const folder = join(cwd, 'empty project');
  await mkdir(folder);
  let card, thread, summary;
  const env = { ...process.env };
  if (process.platform === 'win32') {
    env.PATH = join(env.SystemRoot, 'System32');
    delete env.DEVPILOT_CODEX_BIN;
  }
  let child;
  t.after(async () => {
    if (child?.exitCode === null && !child.signalCode) {
      child.kill();
      await once(child, 'exit');
    }
    await rm(cwd, { force: true, recursive: true });
  });
  let previous;
  for (const first of [true, false]) {
    child = spawn(join(runtime, process.platform === 'win32' ? 'node.exe' : 'node'),
      [join(runtime, 'desktop.mjs')], { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
    const exit = once(child, 'exit');
    const lines = createInterface({ input: child.stdout });
    const [launch] = await Promise.race([once(lines, 'line'), exit]);
    assert.match(launch, /^http:\/\/127\.0\.0\.1:14243\/launch\/[a-f0-9]{64}$/);
    const origin = new URL(launch).origin;
    const headers = { 'x-devpilot-local': '1', 'content-type': 'application/json', origin };
    const get = path => fetch(origin + path, { headers });
    const post = (path, body) => fetch(origin + path, { headers, method: 'POST', body: JSON.stringify(body) });
    assert.equal((await get('/api/health')).status, 403);
    if (previous) assert.equal((await fetch(origin + '/api/health', { headers: previous })).status, 403);
    const start = await fetch(launch, { redirect: 'manual' });
    assert.equal(start.status, 303);
    headers.cookie = start.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(launch)).status, 403);
    assert.equal((await fetch(origin + '/api/health', { headers: { ...headers, origin: 'http://127.0.0.1:4200' } })).status, 403);
    assert.equal((await get('/server.mjs')).status, 404);
    const index = await (await get('/')).text();
    assert.match(index, /<app-root>/);
    const main = index.match(/src="(main-[\w-]+\.js)"/)[1];
    assert.equal((await get('/' + main)).headers.get('content-type'), 'text/javascript');
    assert.ok((await (await get('/api/health')).json()).capabilities.includes('sqlite'));
    const login = await post('/api/auth/login', { username: 'dev', password: 'dev' });
    assert.ok(login.ok);
    headers.cookie += '; ' + login.headers.get('set-cookie').split(';')[0];
    if (first) assert.ok((await post('/api/projects', { name: 'Desktop check' })).ok);
    const projects = await (await get('/api/projects')).json();
    assert.equal(projects[0].name, 'Desktop check');
    if (live) {
      const project = '/api/projects/' + projects[0].id;
      const json = async promise => {
        const response = await promise;
        const value = await response.json();
        assert.ok(response.ok, value?.message);
        return value;
      };
      if (first) {
        const { connectBoard } = await import('../dev-server/fixtures/connected-board.mjs');
        await connectBoard((path, method, body) => fetch(origin + '/api' + path, { method, headers, body: JSON.stringify(body) }), projects[0]);
        await json(fetch(origin + project + '/codex', { method: 'PUT', headers, body: JSON.stringify({ cwd: folder }) }));
        card = await json(post(project + '/items', {
          title: 'Disposable arithmetic check', description: '', acceptance_criteria: [],
          status: 'ideas', type: 'feature', priority: 'medium',
        }));
        await json(post('/api/items/' + card.id + '/codex', {
          mode: 'brainstorm', message: 'Without tools, files or commands, what is 31 times 17? Include the digits in your summary.',
        }));
      }
      const base = '/api/items/' + card.id;
      const deadline = Date.now() + 140000;
      let run = await json(get(base + '/codex'));
      while (first && ['starting', 'running'].includes(run.status) && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 500));
        run = await json(get(base + '/codex'));
      }
      assert.equal(run.status, 'needs_input', run.summary);
      assert.match(run.summary, /\b527\b/);
      if (first) {
        thread = (await json(get(base + '/brainstorms')))[0].id;
        summary = run.summary;
      }
      assert.equal(run.summary, summary);
      const discussion = await json(get(base + '/brainstorms/' + thread));
      assert.ok(discussion.messages.some(m => m.author === 'codex' && m.body.includes(summary)));
      assert.ok((await json(get(project + '/items'))).some(item => item.id === card.id && item.title === card.title));
      t.diagnostic(first ? 'ChatGPT answered 527 on the temporary card' : 'Same card and Codex reply survived restart');
    }
    previous = headers;
    child.stdin.end();
    assert.deepEqual(await exit, [0, null]);
  }
});

test('desktop import copies a snapshot once and refuses replacement', { skip: process.platform !== 'win32' }, async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const { mkdir } = await import('node:fs/promises');
  const { spawnSync } = await import('node:child_process');
  const cwd = await mkdtemp(join(tmpdir(), 'devpilot-import-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, '.local'));
  const source = new DatabaseSync(join(cwd, '.local', 'devpilot.sqlite'));
  source.exec('CREATE TABLE projects(id); INSERT INTO projects VALUES (123)');
  source.close();
  const run = () => spawnSync(process.execPath, [resolve('scripts/import-desktop.mjs')], {
    cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, LOCALAPPDATA: cwd },
  });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(run().stderr, /already exists/);
  const target = new DatabaseSync(join(cwd, 'dev.unidea.devpilot', '.local', 'devpilot.sqlite'), { readOnly: true });
  try {
    assert.equal(target.prepare('SELECT id FROM projects').get().id, 123);
  } finally {
    target.close();
  }
});
