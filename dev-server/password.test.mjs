import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLocalServer } from './server.mjs';

test('a local user can replace only their own password after confirming it', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-password-'));
  const databasePath = join(directory, 'workspace.sqlite');
  let server = await startLocalServer({ port: 0, databasePath });
  t.after(async () => { await server.close(); await rm(directory, { recursive: true, force: true }); });
  const request = (path, method, data, Cookie = '') => fetch(server.url + '/api/auth/' + path, {
    method, headers: { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json', Cookie },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const login = password => request('login', 'POST', { username: 'dev', password });
  const cookie = response => {
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const current = cookie(await login('dev'));
  const other = cookie(await login('dev'));
  const next = 'Example new password 42!';
  const change = (currentPassword, newPassword, session) =>
    request('password', 'PATCH', { currentPassword, newPassword }, session);

  assert.equal((await change('dev', next)).status, 401);
  assert.equal((await change('wrong', next, current)).status, 403);
  assert.equal((await change('dev', 'short', current)).status, 400);
  assert.equal((await change('dev', '        ', current)).status, 400);
  assert.equal((await change('dev', next, current)).status, 200);
  assert.equal((await (await request('session', 'GET', undefined, current)).json()).id, 'local-dev');
  assert.equal(await (await request('session', 'GET', undefined, other)).json(), null);

  await server.close();
  server = await startLocalServer({ port: 0, databasePath });
  assert.equal((await login('dev')).status, 401);
  const updated = await login(next);
  assert.equal(updated.status, 200);
  assert.deepEqual(await updated.json(), { id: 'local-dev', email: 'dev' });
});
