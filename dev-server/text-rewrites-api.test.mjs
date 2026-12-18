import { connectBoard } from './fixtures/connected-board.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { startLocalServer } from './server.mjs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('rewrite HTTP API requires access and leaves card data, notes and run state unchanged', async () => {
  const server = await startLocalServer({ databasePath: ':memory:', port: 0,
    codexCommand: [process.execPath, fileURLToPath(new URL('./fixtures/rewrite-app-server.mjs', import.meta.url))] });
  let cookie = '';
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(`${server.url}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1', Cookie: cookie },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, body: await response.json() };
  };
  try {
    assert.equal((await request('/projects/unknown/codex/rewrite', 'POST', { field: 'title', text: 'Draft' })).status, 401);
    assert.equal((await request('/auth/login', 'POST', { username: 'dev', password: 'dev' })).status, 200);
    const project = (await request('/projects', 'POST', { name: 'Rewrite test' })).body;
    await connectBoard(request, project);
    const item = (await request(`/projects/${project.id}/items`, 'POST', { title: 'Draft', description: 'Original', type: 'task', priority: 'medium', status: 'ideas' })).body;
    const path = `/projects/${project.id}/codex/rewrite`;
    assert.equal((await request(path, 'POST', { field: 'title', text: 'Draft' })).status, 409);
    assert.equal((await request(`/projects/${project.id}/codex`, 'PUT', { cwd: process.cwd() })).status, 200);
    assert.equal((await request(`/projects/${project.id}/codex/text-settings`, 'PUT', {
      automatic_rewriting: true,
    })).status, 200);
    for (const field of ['title', 'description', 'criterion', 'note']) {
      assert.deepEqual(await request(path, 'POST', { field, text: 'Draft' }), { status: 200, body: { text: 'Draft rewritten' } });
    }
    assert.deepEqual(await request(path, 'POST', { field: 'description', text: 'Draft', generate_title: true }), {
      status: 200, body: { text: 'Draft rewritten', title: 'Generated story title' },
    });
    assert.equal((await request(path, 'POST', { field: 'password', text: 'x' })).status, 400);
    assert.equal((await request('/projects/not-owned/codex/rewrite', 'POST', { field: 'title', text: 'Draft' })).status, 404);
    assert.deepEqual((await request(`/projects/${project.id}/items`)).body, [item]);
    assert.deepEqual((await request(`/items/${item.id}/notes`)).body, []);
    assert.equal((await request(`/items/${item.id}/codex`)).body, null);
  } finally { await server.close(); }
});

test('rewrite is blocked by the snapshot API preview guard', async () => {
  const server = await startLocalServer({ databasePath: ':memory:', port: 0, previewContext: { cardNumber: 1 } });
  try {
    const login = await fetch(`${server.url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1' }, body: JSON.stringify({ username: 'dev', password: 'dev' }) });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${server.url}/api/projects/project/codex/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1', Cookie: cookie }, body: JSON.stringify({ field: 'title', text: 'Draft' }) });
    assert.equal(response.status, 403);
  } finally { await server.close(); }
});

test('cancelling an HTTP rewrite confirms its Codex child has stopped before immediate retry', { timeout: 10000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-rewrite-cancel-'));
  const ready = join(directory, 'ready');
  const server = await startLocalServer({ databasePath: ':memory:', port: 0,
    codexCommand: [process.execPath, fileURLToPath(new URL('./fixtures/rewrite-app-server.mjs', import.meta.url))] });
  const controller = new AbortController();
  try {
    const login = await fetch(`${server.url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1' }, body: JSON.stringify({ username: 'dev', password: 'dev' }) });
    const headers = { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1', Cookie: login.headers.get('set-cookie').split(';')[0] };
    const project = await (await fetch(`${server.url}/api/projects`, { method: 'POST', headers, body: JSON.stringify({ name: 'Cancellation test' }) })).json();
    await connectBoard((path, method, body) => fetch(server.url + "/api" + path, { method, headers, body: JSON.stringify(body) }), project);
    const configured = await fetch(`${server.url}/api/projects/${project.id}/codex`, { method: 'PUT', headers, body: JSON.stringify({ cwd: process.cwd() }) });
    assert.equal(configured.status, 200);
    const url = `${server.url}/api/projects/${project.id}/codex/rewrite`;
    const request_id = '00000000-0000-0000-0000-000000000001';
    const pending = fetch(url, { method: 'POST', headers, signal: controller.signal, body: JSON.stringify({ field: 'note', text: `WAIT:${ready}`, request_id }) });
    const cancelled = assert.rejects(pending, error => error.name === 'AbortError');
    let pid;
    for (let count = 0; count < 200; count++) {
      try { pid = Number(await readFile(ready, 'utf8')); break; } catch { await new Promise(resolve => setTimeout(resolve, 10)); }
    }
    assert.ok(pid, 'The fixture must reach an active generation before cancellation.');
    const stop = fetch(`${url}/cancel`, { method: 'POST', headers, body: JSON.stringify({ request_id }) });
    controller.abort();
    await cancelled;
    assert.equal((await stop).status, 200);
    assert.throws(() => process.kill(pid, 0), 'Cancellation acknowledgement must wait for the Codex child to exit.');
    const retry = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ field: 'title', text: 'Retry' }) });
    assert.equal(retry.status, 200);
    assert.deepEqual(await retry.json(), { text: 'Retry rewritten' });
    assert.throws(() => process.kill(pid, 0), 'Cancelled Codex child must have exited before retry completes.');
  } finally {
    controller.abort();
    await server.close();
    assert.ok(directory.startsWith(join(tmpdir(), 'dp-rewrite-cancel-')));
    await rm(directory, { recursive: true, force: true });
  }
});
