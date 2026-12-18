import { seedBoard } from './fixtures/connected-board.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLocalServer } from './server.mjs';
import { Workspace } from './workspace.mjs';

test('preview checklist updates only the live source card with authenticated, conflict-safe user checks', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-preview-checklist-'));
  const livePath = join(directory, 'live.sqlite');
  const main = await startLocalServer({ port: 0, databasePath: livePath });
  const db = new DatabaseSync(livePath);
  const workspace = new Workspace(db);
  const project = seedBoard(workspace, 'local-dev', 'Main');
  const criteria = [{ text: 'First', completed: false }, { text: 'Second', completed: false }];
  const source = workspace.saveItem('local-dev', project.id, {
    title: 'Source', description: '', type: 'feature', priority: 'medium', status: 'testing', acceptance_criteria: criteria,
  });
  const other = workspace.saveItem('local-dev', project.id, {
    title: 'Other', description: '', type: 'task', priority: 'medium', status: 'todo', acceptance_criteria: criteria,
  });
  const preview = await startLocalServer({ port: 0, databasePath: ':memory:', sessionDatabasePath: livePath,
    previewContext: { cardNumber: source.card_number, cardTitle: source.title, mainUrl: main.url } });
  t.after(async () => { await preview.close(); db.close(); await main.close(); await rm(directory, { recursive: true, force: true }); });
  const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
  const call = (server, method = 'GET', value) => fetch(server.url + '/api/preview-checklist', {
    method, headers, ...(value ? { body: JSON.stringify(value) } : {}),
  });
  assert.equal((await call(preview)).status, 401);
  assert.equal((await call(preview, 'PATCH', {})).status, 401);
  const login = await fetch(main.url + '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ username: 'dev', password: 'dev' }) });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await call(main)).status, 404);
  let response = await call(preview);
  assert.equal(response.status, 200);
  const initial = await response.json();
  assert.deepEqual(initial.criteria, criteria);
  const change = { revision: initial.revision, index: 0, completed: true, status: 'done', itemId: other.id };
  assert.equal((await call(preview, 'PATCH', { ...change, completed: 'yes' })).status, 400);
  assert.equal((await call(preview, 'PATCH', { ...change, index: 2 })).status, 400);
  response = await call(preview, 'PATCH', change);
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.deepEqual(saved.criteria[0], { text: 'First', completed: true, checked_by: 'user' });
  assert.deepEqual(workspace.item(source.id, 'local-dev').acceptance_criteria, saved.criteria);
  assert.equal(workspace.activity('local-dev', source.id).at(-1).actor, 'user');
  assert.deepEqual(workspace.item(other.id, 'local-dev').acceptance_criteria, criteria);
  assert.equal(workspace.item(source.id, 'local-dev').status, 'testing');
  assert.equal((await call(preview, 'PATCH', { ...change, index: 1 })).status, 409);
  const unchecked = await call(preview, 'PATCH', { revision: saved.revision, index: 0, completed: false });
  assert.equal(unchecked.status, 200);
  assert.deepEqual((await unchecked.json()).criteria, criteria);
  const edited = [{ text: 'Updated in main', completed: false }, ...criteria];
  workspace.saveItem('local-dev', project.id, { acceptance_criteria: edited }, source.id);
  assert.deepEqual((await (await call(preview)).json()).criteria, edited);
  assert.equal((await call(preview, 'PATCH', change)).status, 409);
  // The preview's normal item API still reads its empty snapshot.
  assert.equal((await fetch(preview.url + '/api/items/' + source.id, { headers })).status, 404);
  db.prepare("insert into users values('other','other','salt','hash')").run();
  db.prepare("update projects set owner_id='other' where id=?").run(project.id);
  assert.equal((await call(preview)).status, 404);
  assert.equal((await call(preview, 'PATCH', change)).status, 404);
});
