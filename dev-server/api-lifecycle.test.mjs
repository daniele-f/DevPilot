import { connectBoard } from './fixtures/connected-board.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, appendFile, rm } from 'node:fs/promises';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('the launcher reloads committed backend changes after the active Codex run ends', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'devpilot-api-lifetime-'));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: directory, windowsHide: true, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('init', '-b', 'main');
  const commit = message => {
    git('add', 'dev-server', 'frontend.txt');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', message);
  };
  await mkdir(join(directory, 'dev-server'));
  await writeFile(join(directory, 'frontend.txt'), 'original');
  const worker = join(directory, 'dev-server', 'api.mjs');
  const serverModule = new URL('./server.mjs', import.meta.url).href;
  const fixture = fileURLToPath(new URL('./fixtures/codex-app-server.mjs', import.meta.url));
  await writeFile(worker, `import {startLocalServer, enableLauncherRestart} from ${JSON.stringify(serverModule)};
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
const port = existsSync('port.txt') ? Number(readFileSync('port.txt', 'utf8')) : 0;
const api = await startLocalServer({port, databasePath:'workspace.sqlite', codexCommand:${JSON.stringify([process.execPath, fixture])}});
writeFileSync('port.txt', new URL(api.url).port);
enableLauncherRestart(api);
console.log(api.url);
`);
  commit('baseline');
  const { superviseLocalApi } = await import('../scripts/local-api-process.mjs');
  let failure;
  const log = join(directory, 'api.log');
  const logFd = openSync(log, 'a');
  const supervisor = superviseLocalApi({
    entrypoint: worker, cwd: directory, stdio: ['ignore', logFd, logFd], interval: 100,
    onExit: (error, code) => { failure = error ?? new Error(`The API exited with status ${code}`); },
  });
  t.after(async () => {
    const child = supervisor.stop();
    if (child?.pid) {
      const exited = new Promise(resolve => child.once('close', resolve));
      if (process.platform === 'win32' && child.exitCode === null) {
        const result = spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        if (result.status !== 0) child.kill();
      } else child.kill();
      await exited;
    }
    closeSync(logFd);
    assert.ok(directory.startsWith(join(tmpdir(), 'devpilot-api-lifetime-')));
    await rm(directory, { recursive: true, force: true });
  });
  const addresses = () => readFileSync(log, 'utf8').match(/^http:\/\/127\.0\.0\.1:\d+/gm) ?? [];
  const waitFor = async (condition, message) => {
    const deadline = Date.now() + 10000;
    while (!condition()) {
      assert.ifError(failure);
      assert.ok(Date.now() < deadline, message);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };
  await waitFor(() => addresses().length === 1, 'API startup timed out');
  const [url] = addresses();
  let cookie = '';
  const request = async (path, method = 'GET', value) => {
    const res = await fetch(url + '/api' + path, { method, headers: { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1', Cookie: cookie }, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    assert.equal(res.status, 200);
    return res.json();
  };
  await request('/auth/login', 'POST', { username: 'dev', password: 'dev' });
  await appendFile(join(directory, 'frontend.txt'), '\nfrontend only');
  commit('frontend change');
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.deepEqual(addresses(), [url]);
  await appendFile(worker, '\n// Uncommitted backend edit.\n');
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.deepEqual(addresses(), [url], 'The API must ignore uncommitted changes');
  const project = await request('/projects', 'POST', { name: 'Stable runner' });
  await connectBoard(request, project);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd: directory });
  const story = await request(`/projects/${project.id}/items`, 'POST', { title: 'Keep running', description: 'MODE:hang', type: 'task', priority: 'medium', status: 'todo' });
  await request(`/items/${story.id}/codex`, 'POST', {});
  for (let i = 0; i < 100; i++) {
    const state = await request(`/items/${story.id}/codex`);
    if (state.status === 'running') break;
    assert.ok(i < 99, 'Run must start');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  commit('backend change');
  await new Promise(resolve => setTimeout(resolve, 1500));
  const state = await request(`/items/${story.id}/codex`);
  assert.equal(state.status, 'running');
  assert.deepEqual(addresses(), [url], 'The API must stay up while Codex is running');
  assert.equal((await request(`/items/${story.id}/codex/stop`, 'POST', {})).status, 'interrupted');
  await waitFor(() => addresses().length === 2, 'The API did not restart after the run stopped');
  assert.deepEqual(addresses(), [url, url], 'The replacement must use the same port');
  assert.equal((await request('/auth/session')).email, 'dev');
  assert.ok((await request('/projects')).some(entry => entry.id === project.id));
});
