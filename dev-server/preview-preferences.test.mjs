import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLocalServer } from './server.mjs';

test('preview preferences persist across previews and restarts with authenticated partial updates', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-preview-preferences-'));
  const livePath = join(directory, 'live.sqlite');
  let main = await startLocalServer({ port: 0, databasePath: livePath });
  const options = { port: 0, databasePath: ':memory:', sessionDatabasePath: livePath,
    previewContext: { cardNumber: 1, cardTitle: 'Preview', mainUrl: main.url } };
  const previews = [await startLocalServer(options), await startLocalServer(options)];
  t.after(async () => {
    for (const preview of previews) await preview.close();
    await main.close();
    await rm(directory, { recursive: true, force: true });
  });
  const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
  const call = (server, method = 'GET', value) => fetch(server.url + '/api/preview-preferences', {
    method, headers, ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  });
  assert.equal((await call(previews[0])).status, 401);
  assert.equal((await call(previews[0], 'PATCH', { checklistLeft: true })).status, 401);
  const login = await fetch(main.url + '/api/auth/login', { method: 'POST', headers,
    body: JSON.stringify({ username: 'dev', password: 'dev' }) });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await call(main)).status, 404);
  let response = await call(previews[0]);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { checklistLeft: false, newestFirst: false });
  for (const invalid of [null, [], { checklistLeft: 'left' }, { newestFirst: 1 }, { arbitrary: true }, {}])
    assert.equal((await call(previews[0], 'PATCH', invalid)).status, 400);
  assert.equal((await call(previews[0], 'PATCH', { checklistLeft: true })).status, 200);
  assert.equal((await call(previews[1], 'PATCH', { newestFirst: true })).status, 200);
  const saved = { checklistLeft: true, newestFirst: true };
  assert.deepEqual(await (await call(previews[0])).json(), saved);
  await main.close();
  main = await startLocalServer({ port: 0, databasePath: livePath });
  previews.push(await startLocalServer(options));
  assert.deepEqual(await (await call(previews[2])).json(), saved);
  const db = new DatabaseSync(livePath);
  try {
    db.prepare("insert into users values ('other','other','salt','hash')").run();
    // Reuse the authenticated session with a different user to verify storage is user scoped.
    db.prepare("update local_sessions set user_id='other'").run();
    assert.deepEqual(await (await call(previews[1])).json(), { checklistLeft: false, newestFirst: false });
    assert.equal((await call(previews[1], 'PATCH', { newestFirst: true })).status, 200);
    db.prepare("update local_sessions set user_id='local-dev'").run();
    assert.deepEqual(await (await call(previews[1])).json(), saved);
    assert.equal((await call(previews[1], 'PATCH', { checklistLeft: false, newestFirst: false })).status, 200);
    assert.deepEqual(await (await call(previews[0])).json(), { checklistLeft: false, newestFirst: false });
  } finally { db.close(); }
});
