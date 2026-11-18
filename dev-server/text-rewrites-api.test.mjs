import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { startLocalServer } from './server.mjs';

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
    const item = (await request(`/projects/${project.id}/items`, 'POST', { title: 'Draft', description: 'Original', type: 'task', priority: 'medium', status: 'ideas' })).body;
    const path = `/projects/${project.id}/codex/rewrite`;
    assert.equal((await request(path, 'POST', { field: 'title', text: 'Draft' })).status, 409);
    assert.equal((await request(`/projects/${project.id}/codex`, 'PUT', { cwd: process.cwd() })).status, 200);
    for (const field of ['title', 'description', 'criterion', 'note']) {
      assert.deepEqual(await request(path, 'POST', { field, text: 'Draft' }), { status: 200, body: { text: 'Draft rewritten' } });
    }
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
