import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scryptSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { startLocalServer } from './server.mjs';

test('local display names are private, persistent, and import cannot overwrite a saved name', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-display-name-'));
  const databasePath = join(directory, 'main.sqlite');
  let main = await startLocalServer({ port: 0, databasePath });
  let preview;
  t.after(async () => {
    await preview?.close();
    await main.close();
    await rm(directory, { recursive: true, force: true });
  });
  const db = new DatabaseSync(databasePath);
  db.prepare('insert into users values (?,?,?,?)')
    .run('other', 'other', 'salt', scryptSync('other', 'salt', 64).toString('hex'));
  db.close();
  const request = (server, path, cookie, method = 'GET', body) => fetch(server.url + '/api/auth/' + path, {
    method, headers: { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json', Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const login = async username => {
    const response = await request(main, 'login', '', 'POST', { username, password: username });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const profile = (server, cookie, body) => request(server, 'display-name', cookie, body ? 'PATCH' : 'GET', body);
  const read = async (server, cookie) => {
    const response = await profile(server, cookie);
    assert.equal(response.status, 200);
    return response.json();
  };
  const save = async (server, cookie, name, importOnly) => {
    const response = await profile(server, cookie, { accountId: 'local-dev', name, importOnly });
    assert.equal(response.status, 200);
    return (await response.json()).name;
  };
  assert.equal((await profile(main, '')).status, 401);
  const first = await login('dev');
  const second = await login('dev');
  const other = await login('other');
  assert.deepEqual(await read(main, first), { accountId: 'local-dev', name: null, readOnly: false });
  assert.equal((await profile(main, '', { accountId: 'local-dev', name: 'No session' })).status, 401);
  assert.equal((await profile(main, other, { accountId: 'local-dev', name: 'Wrong account' })).status, 409);
  for (const name of ['', ' \t\u00a0', 'x'.repeat(81)]) {
    assert.equal((await profile(main, first, { accountId: 'local-dev', name })).status, 400);
  }
  const imports = await Promise.all([' Browser name ', 'Other browser name'].map(name => save(main, first, name, true)));
  assert.ok(['Browser name', 'Other browser name'].includes(imports[0]));
  assert.equal(imports[1], imports[0], 'Only one browser name can win the import');
  assert.equal((await read(main, second)).name, imports[0]);
  assert.equal(await save(main, second, 'Saved name', false), 'Saved name');
  assert.equal(await save(main, first, 'Old browser copy', true), 'Saved name');
  assert.equal((await read(main, other)).name, null);

  preview = await startLocalServer({ port: 0, databasePath: ':memory:', sessionDatabasePath: databasePath });
  assert.deepEqual(await read(preview, first), { accountId: 'local-dev', name: 'Saved name', readOnly: true });
  for (const importOnly of [false, true]) {
    assert.equal((await profile(preview, first, { accountId: 'local-dev', name: 'Preview write', importOnly })).status, 403);
  }
  await main.close();
  main = await startLocalServer({ port: 0, databasePath });
  assert.equal((await read(main, await login('dev'))).name, 'Saved name');
});
