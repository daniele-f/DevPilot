import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalServer } from './server.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('previews share live login, rotation and logout while project data stays isolated', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-preview-auth-'));
  const databasePath = join(directory, 'main.sqlite');
  const main = await startLocalServer({ port: 0, databasePath });
  const preview = await startLocalServer({ port: 0, databasePath: join(directory, 'a.sqlite'), sessionDatabasePath: databasePath });
  const second = await startLocalServer({ port: 0, databasePath: join(directory, 'b.sqlite'), sessionDatabasePath: databasePath });
  t.after(async () => { await second.close(); await preview.close(); await main.close(); await rm(directory, { recursive:true, force:true }); });
  const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
  const login = async (api, Cookie='') => {
    const response = await fetch(api.url + '/api/auth/login', { method: 'POST', headers: { ...headers, Cookie }, body: JSON.stringify({ username: 'dev', password: 'dev' }) });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const liveCookie = await login(main);
  assert.match(liveCookie, /^devpilot_local=/);
  const session = async (api, Cookie) => (await fetch(api.url + '/api/auth/session', { headers:{ ...headers, Cookie } })).json();
  for (const api of [main, preview, second]) assert.equal((await session(api, liveCookie))?.id, 'local-dev');
  await fetch(preview.url+'/api/projects', { method:'POST', headers:{ ...headers, Cookie:liveCookie }, body:JSON.stringify({name:'Preview only'}) });
  for (const api of [main, second]) assert.equal((await (await fetch(api.url+'/api/projects', {headers:{...headers,Cookie:liveCookie}})).json()).length,0);
  const cookies = await login(preview, liveCookie);
  for (const api of [main, preview, second]) {
    assert.equal(await session(api, liveCookie),null);
    assert.equal((await session(api,cookies))?.id,'local-dev');
  }
  const logout = await fetch(preview.url + '/api/auth/logout', { method: 'POST', headers: { ...headers, Cookie: cookies }, body: '{}' });
  assert.match(logout.headers.get('set-cookie'), /^devpilot_local=;/);
  for (const api of [main, preview, second]) assert.equal(await session(api,cookies),null);
  const fresh = await login(main);
  for (const api of [preview, second]) assert.equal((await session(api,fresh))?.id,'local-dev');
});
