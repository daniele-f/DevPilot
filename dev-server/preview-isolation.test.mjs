import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalServer } from './server.mjs';

const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
async function login(api) {
  const result = await fetch(api.url + '/api/auth/login', { method: 'POST', headers,
    body: JSON.stringify({ username: 'dev', password: 'dev' }) });
  assert.equal(result.status, 200);
  return result.headers.get('set-cookie').split(';')[0];
}

test('main rejects preview origins even with a valid shared login cookie', async t => {
  const api = await startLocalServer({ databasePath: ':memory:', port: 0, browserOrigin: 'http://127.0.0.1:4200' });
  t.after(() => api.close());
  const Cookie = await login(api);
  for (const Origin of ['http://127.0.0.1:43000', 'http://localhost:43000', 'null']) {
    const result = await fetch(api.url + '/api/projects', { method: 'POST',
      headers: { ...headers, Cookie, Origin }, body: JSON.stringify({ name: 'Escaped preview' }) });
    assert.equal(result.status, 403, Origin);
  }
  for (const [method, path] of [
    ['POST', '/api/projects/source/items'], ['PUT', '/api/items/source'],
    ['DELETE', '/api/items/source'], ['POST', '/api/items/source/notes'],
    ['POST', '/api/items/source/codex'], ['POST', '/api/items/source/codex/merge'],
    ['POST', '/mcp'], ['POST', '/oauth/consent'],
  ]) {
    const result = await fetch(api.url + path, { method,
      headers: { ...headers, Cookie, Origin: 'http://127.0.0.1:43000' }, body: '{}' });
    assert.equal(result.status, 403, path);
  }
  const projects = await fetch(api.url + '/api/projects', { headers: { ...headers, Cookie } });
  assert.deepEqual(await projects.json(), []);
  const allowed = await fetch(api.url + '/api/projects', { method: 'POST',
    headers: { ...headers, Cookie, Origin: 'http://127.0.0.1:4200' }, body: JSON.stringify({ name: 'Main only' }) });
  assert.equal(allowed.status, 200);
});

test('preview rejects agent and workspace mutations before accessing copied project folders', async t => {
  const api = await startLocalServer({ databasePath: ':memory:', port: 0,
    previewContext: { cardNumber: 1, cardTitle: 'Source', mainUrl: 'http://127.0.0.1:4200' } });
  t.after(() => api.close());
  const Cookie = await login(api);
  for (const path of ['/api/connections/server', '/api/projects/copied/connections', '/mcp', '/authorize', '/token']) {
    assert.equal((await fetch(api.url + path, { headers: { ...headers, Cookie } })).status, 403, path);
  }
  for (const [method, path] of [
    ['POST', '/api/items/copied/codex'], ['POST', '/api/items/copied/codex/merge'],
    ['POST', '/api/items/copied/codex/reply'], ['POST', '/api/items/copied/codex/start-preview'],
    ['PUT', '/api/projects/copied/codex'], ['PUT', '/api/items/copied/codex/permissions'],
  ]) {
    const response = await fetch(api.url + path, { method, headers: { ...headers, Cookie }, body: '{}' });
    assert.equal(response.status, 403, path);
  }
  const project = await fetch(api.url + '/api/projects', { method: 'POST', headers: { ...headers, Cookie }, body: JSON.stringify({ name: 'Snapshot edits allowed' }) });
  assert.equal(project.status, 200);
});
