import { connectBoard } from './fixtures/connected-board.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { startLocalServer } from './server.mjs';
import { startPreviewGuard } from './preview-guard.mjs';

test('preview model pickers use sample choices and save only to the snapshot', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-preview-models-'));
  const livePath = join(directory, 'live.sqlite');
  const snapshotPath = join(directory, 'snapshot.sqlite');
  const main = await startLocalServer({ port: 0, databasePath: livePath });
  let preview, guard;
  t.after(async () => {
    await guard?.close();
    await preview?.close();
    await main.close();
    await rm(directory, { recursive: true, force: true });
  });
  const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
  const call = (server, path, method = 'GET', value) => fetch(server.url + '/api' + path, {
    method, headers, body: value === undefined ? undefined : JSON.stringify(value),
  });
  const read = async (...args) => {
    const response = await call(...args);
    assert.equal(response.status, 200, args[1]);
    return response.json();
  };
  const login = await call(main, '/auth/login', 'POST', { username: 'dev', password: 'dev' });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  const project = await read(main, '/projects', 'POST', { name: 'Project' });
  await connectBoard(read.bind(null, main), project);
  const other = await read(main, '/projects', 'POST', { name: 'Other project' });
  await connectBoard(read.bind(null, main), other);
  const story = await read(main, `/projects/${project.id}/items`, 'POST', {
    title: 'Story', description: '', type: 'feature', priority: 'medium', status: 'todo',
  });
  const db = new DatabaseSync(livePath, { readOnly: true });
  try { await backup(db, snapshotPath); }
  finally { db.close(); }
  preview = await startLocalServer({
    port: 0, databasePath: snapshotPath, sessionDatabasePath: livePath,
    codexCommand: ['must-not-launch-codex-in-preview'],
  });
  guard = await startPreviewGuard(preview.url);

  const models = await read(guard, `/projects/${project.id}/codex-model-options`);
  assert.ok(models.length >= 2);
  assert.ok(models.every(model => /sample/i.test(model.label)));
  const projectPath = `/projects/${project.id}/codex-model-preference`;
  const storyPath = `/items/${story.id}/codex-model-preference`;
  assert.deepEqual(await read(guard, projectPath), { model: null });
  assert.deepEqual(await read(guard, projectPath, 'PUT', { model: models[0].id }), { model: models[0].id });
  assert.deepEqual(await read(guard, storyPath, 'PUT', { model: models[1].id }), { model: models[1].id });
  assert.deepEqual(await read(guard, storyPath), { model: models[1].id });
  assert.deepEqual(await read(guard, storyPath, 'PUT', { model: null }), { model: null });
  assert.deepEqual(await read(guard, projectPath), { model: models[0].id });
  assert.deepEqual(await read(guard, `/projects/${other.id}/codex-model-preference`), { model: null });
  assert.deepEqual(await read(main, projectPath), { model: null });
  assert.deepEqual(await read(main, storyPath), { model: null });
  assert.equal((await call(guard, '/items/missing/codex-model-preference', 'PUT', { model: models[0].id })).status, 404);
  assert.equal((await call(guard, `/projects/${project.id}/codex/models`)).status, 403);
  assert.equal((await call(guard, `/items/${story.id}/codex`, 'POST', {})).status, 403);
});
