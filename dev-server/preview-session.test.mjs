import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalServer } from './server.mjs';

test('health exposes the preview story number without requiring login', async t => {
  const main = await startLocalServer({ port: 0, databasePath: ':memory:' });
  const preview = await startLocalServer({ port: 0, databasePath: ':memory:', previewStoryNumber: 10000057 });
  t.after(async () => { await main.close(); await preview.close(); });
  for (const [api, expected] of [[main, null], [preview, 10000057]]) {
    const response = await fetch(api.url + '/api/health', { headers: { 'X-DevPilot-Local': '1' } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).preview_story_number, expected);
  }
});

test('preview login and logout cookies are independent of the live workspace', async t => {
  const main = await startLocalServer({ port: 0, databasePath: ':memory:' });
  const preview = await startLocalServer({ port: 0, databasePath: ':memory:', sessionCookie: 'devpilot_preview_4567' });
  t.after(async () => { await main.close(); await preview.close(); });
  const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
  const login = async api => {
    const response = await fetch(api.url + '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ username: 'dev', password: 'dev' }) });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const liveCookie = await login(main), previewCookie = await login(preview);
  assert.match(liveCookie, /^devpilot_local=/);
  assert.match(previewCookie, /^devpilot_preview_4567=/);
  const cookies = `${liveCookie}; ${previewCookie}`;
  for (const api of [main, preview]) assert.ok(await (await fetch(api.url + '/api/auth/session', { headers: { ...headers, Cookie: cookies } })).json());
  const logout = await fetch(preview.url + '/api/auth/logout', { method: 'POST', headers: { ...headers, Cookie: cookies }, body: '{}' });
  assert.match(logout.headers.get('set-cookie'), /^devpilot_preview_4567=;/);
  assert.ok(await (await fetch(main.url + '/api/auth/session', { headers: { ...headers, Cookie: cookies } })).json());
});
