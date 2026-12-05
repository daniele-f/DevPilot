import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalServer } from './server.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

test('previews read live login while auth mutations remain in main and project data stays isolated', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-preview-auth-'));
  const databasePath = join(directory, 'main.sqlite');
  const main = await startLocalServer({ port: 0, databasePath });
  const liveDb = new DatabaseSync(databasePath);
  const expired = 'a'.repeat(64);
  const hash = createHash('sha256').update(expired).digest('hex');
  liveDb.prepare('insert into local_sessions values (?,?,?)').run(hash, 'local-dev', 0);
  const preview = await startLocalServer({ port: 0, databasePath: join(directory, 'a.sqlite'), sessionDatabasePath: databasePath });
  const second = await startLocalServer({ port: 0, databasePath: join(directory, 'b.sqlite'), sessionDatabasePath: databasePath });
  t.after(async () => { await second.close(); await preview.close(); liveDb.close(); await main.close(); await rm(directory, { recursive:true, force:true }); });
  const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
  const login = async (api, Cookie='') => {
    const response = await fetch(api.url + '/api/auth/login', { method: 'POST', headers: { ...headers, Cookie }, body: JSON.stringify({ username: 'dev', password: 'dev' }) });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const liveCookie = await login(main);
  assert.match(liveCookie, /^devpilot_local=/);
  const session = async (api, Cookie) => (await fetch(api.url + '/api/auth/session', { headers:{ ...headers, Cookie } })).json();
  assert.equal(await session(preview, `devpilot_local=${expired}`), null);
  assert.ok(liveDb.prepare('select 1 from local_sessions where token_hash=?').get(hash), 'preview startup and expired-session reads must not clean up live sessions');
  for (const api of [main, preview, second]) assert.equal((await session(api, liveCookie))?.id, 'local-dev');
  await fetch(preview.url+'/api/projects', { method:'POST', headers:{ ...headers, Cookie:liveCookie }, body:JSON.stringify({name:'Preview only'}) });
  for (const api of [main, second]) assert.equal((await (await fetch(api.url+'/api/projects', {headers:{...headers,Cookie:liveCookie}})).json()).length,0);
  for (const [action, method, data] of [
    ['login', 'POST', { username: 'dev', password: 'dev' }],
    ['logout', 'POST', {}],
    ['password', 'PATCH', { currentPassword: 'dev', newPassword: 'PreviewChange42!' }],
  ]) {
    const denied = await fetch(preview.url + '/api/auth/' + action, { method,
      headers: { ...headers, Cookie: liveCookie }, body: JSON.stringify(data) });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('set-cookie'), null);
    assert.equal((await session(main, liveCookie))?.id, 'local-dev');
  }
  const cookies = await login(main, liveCookie);
  for (const api of [main, preview, second]) {
    assert.equal(await session(api, liveCookie),null);
    assert.equal((await session(api,cookies))?.id,'local-dev');
  }
  const logout = await fetch(main.url + '/api/auth/logout', { method: 'POST', headers: { ...headers, Cookie: cookies }, body: '{}' });
  assert.match(logout.headers.get('set-cookie'), /^devpilot_local=;/);
  for (const api of [main, preview, second]) assert.equal(await session(api,cookies),null);
  const fresh = await login(main);
  for (const api of [preview, second]) assert.equal((await session(api,fresh))?.id,'local-dev');
});
