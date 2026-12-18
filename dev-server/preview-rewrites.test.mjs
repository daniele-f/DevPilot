import { connectBoard } from './fixtures/connected-board.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLocalServer } from './server.mjs';
import { previewRewrites } from './preview-rewrites.mjs';
import { startPreviewGuard } from './preview-guard.mjs';

test('trusted preview rewriting authenticates live sessions and never executes the snapshot API', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-preview-rewrites-'));
  const databasePath = join(directory, 'live.sqlite');
  const main = await startLocalServer({ databasePath, port: 0 });
  let snapshotCalls = 0;
  const snapshot = createServer((req, res) => { snapshotCalls++; res.end('snapshot'); });
  await new Promise(resolve => snapshot.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:49999';
  const rewrites = previewRewrites(databasePath, origin, {
    command: [process.execPath, fileURLToPath(new URL('./fixtures/rewrite-app-server.mjs', import.meta.url))],
  });
  const guard = await startPreviewGuard(`http://127.0.0.1:${snapshot.address().port}`, { rewrites });
  t.after(async () => {
    await guard.close(); await rewrites.close();
    await new Promise(resolve => snapshot.close(resolve)); await main.close();
    await rm(directory, { recursive: true, force: true });
  });
  const headers = { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1' };
  const login = await fetch(main.url + '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ username: 'dev', password: 'dev' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const live = async (path, method = 'GET', value) => {
    const response = await fetch(main.url + '/api' + path, { method, headers: { ...headers, Cookie }, ...(value ? { body: JSON.stringify(value) } : {}) });
    assert.equal(response.status, 200); return response.json();
  };
  const project = await live('/projects', 'POST', { name: 'Live source' });
  await connectBoard(live, project);
  await live(`/projects/${project.id}/codex`, 'PUT', { cwd: directory });
  await live(`/projects/${project.id}/codex/model`, 'PUT', { model: 'fixture-project' });
  assert.equal((await fetch(guard.url + `/api/projects/${project.id}/codex/models`, { headers: { ...headers, Cookie } })).status, 403);
  const before = await live(`/projects/${project.id}/items`);
  const path = `/api/projects/${project.id}/codex/rewrite`;
  const request = (route = path, extra = {}, body = { field: 'description', text: 'Draft', generate_title: true }) => fetch(guard.url + route, {
    method: 'POST', headers: { ...headers, Cookie, Origin: origin, ...extra }, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  assert.equal((await request(path, { Cookie: '' })).status, 401);
  assert.equal((await request(path, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await request(path, { 'X-DevPilot-Local': '' })).status, 403);
  assert.equal((await request('/api/projects/other/codex/rewrite')).status, 404);
  assert.equal((await request(path, {}, '{broken')).status, 400);
  assert.equal((await request(path, {}, { field: 'password', text: 'Draft' })).status, 400);
  assert.equal((await request(path, {}, ' '.repeat(256001))).status, 413);
  const result = await request();
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { text: 'Draft rewritten', title: 'Generated story title' });
  const selectedModel = await request(path, {}, { field: 'title', text: 'MODEL:fixture-project' });
  assert.deepEqual(await selectedModel.json(), { text: 'MODEL:fixture-project rewritten' });
  const id = '00000000-0000-0000-0000-000000000001';
  assert.equal((await request(path + '/cancel', {}, { request_id: id })).status, 200);
  assert.equal((await request(path, {}, { field: 'title', text: 'Draft', request_id: id })).status, 500);
  for (const route of [`/api/projects/${project.id}/codex`, '/api/items/copied/codex', path + '/extra', '/api/connections/server'])
    assert.equal((await request(route)).status, 403, route);
  assert.equal(snapshotCalls, 0);
  assert.deepEqual(await live(`/projects/${project.id}/items`), before);
});
