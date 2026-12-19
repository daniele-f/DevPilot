import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLocalServer } from './server.mjs';

test('local project folders persist without overwriting existing files or registering failed projects', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'devpilot-location-')));
  let server = await startLocalServer({ port: 0, databasePath: join(root, 'test.sqlite') });
  t.after(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
  const request = (path, body) => fetch(server.url + '/api/' + path, {
    headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body),
  });
  const login = await request('auth/login', { username: 'dev', password: 'dev' });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  const create = (name, mode, path = root) => request('projects', { name, location: { mode, path } });
  const folder = join(root, 'Fresh folder');
  const fresh = await (await create('Fresh folder', 'new')).json();
  assert.deepEqual(await readdir(folder), []);
  const file = join(folder, 'keep.txt');
  await writeFile(file, 'original');
  const linked = await (await create('Linked', 'existing', folder)).json();
  for (const project of [fresh, linked])
    assert.equal((await (await request('projects/' + project.id + '/codex')).json()).cwd, folder);
  assert.equal((await create('Fresh folder', 'new')).status, 409);
  assert.equal((await create('../escape', 'new')).status, 400);
  assert.equal((await create('Bad', 'existing', file)).status, 400);
  assert.equal((await create('Bad', 'existing', join(root, 'missing'))).status, 400);
  assert.equal(await readFile(file, 'utf8'), 'original');
  const projects = async () => (await request('projects')).json();
  const path = 'projects/' + fresh.id;
  const story = { title: 'First', description: '', type: 'idea', status: 'ideas', priority: 'medium' };
  assert.equal(fresh.onboarding, 'repository');
  const choose = async cwd => {
    const saved = await fetch(server.url + '/api/' + path + '/codex/repository', {
      method: 'PUT', headers, body: JSON.stringify({ cwd, mode: 'direct', status: 'none' }),
    });
    assert.equal(saved.status, 200);
    assert.equal((await (await request(path + '/onboarding', { direction: 'repository' })).json()).onboarding, 'codex');
  };
  assert.equal((await request(path + '/onboarding', {})).status, 409);
  await choose(folder);
  assert.equal((await request(path + '/items', story)).status, 409);
  for (let i = 0; i < 2; i++)
    assert.equal((await (await request(path + '/onboarding', {})).json()).onboarding, 'connect');
  await server.close();
  server = await startLocalServer({ port: 0, databasePath: join(root, 'test.sqlite') });
  const resumed = await request('auth/login', { username: 'dev', password: 'dev' });
  headers.Cookie = resumed.headers.get('set-cookie').split(';')[0];
  assert.deepEqual((await projects()).map(p => [p.id, p.onboarding]), [[fresh.id, 'connect'], [linked.id, 'repository']]);
  assert.equal((await projects()).find(p => p.id === fresh.id).repository_mode, 'direct');
  const setup = action => request(path + '/onboarding', action);
  const back = from => setup({ direction: 'back', from });
  assert.equal((await (await back('connect')).json()).onboarding, 'codex');
  assert.equal((await back('connect')).status, 409);
  assert.equal((await (await back('codex')).json()).onboarding, 'repository');
  const details = await (await back('repository')).json();
  assert.equal(details.onboarding, 'details');
  assert.equal(details.name, fresh.name);
  assert.equal(details.setup_folder, folder);
  // Leaving without submitting makes no changes. Resume from persisted details.
  await server.close();
  server = await startLocalServer({ port: 0, databasePath: join(root, 'test.sqlite') });
  const again = await request('auth/login', { username: 'dev', password: 'dev' });
  headers.Cookie = again.headers.get('set-cookie').split(';')[0];
  assert.deepEqual((await projects())[0], details);
  const edit = { direction: 'save', name: 'Updated', path: root,
    previousName: details.name, previousFolder: details.setup_folder };
  assert.equal((await setup({ ...edit, name: '  ' })).status, 400);
  assert.equal((await setup({ ...edit, path: file })).status, 400);
  assert.equal((await setup({ ...edit, previousName: 'stale' })).status, 409);
  assert.deepEqual((await projects())[0], details);
  const updated = await (await setup(edit)).json();
  assert.equal(updated.id, fresh.id);
  assert.equal(updated.name, 'Updated');
  assert.equal(updated.onboarding, 'repository');
  assert.equal(updated.repository_mode, null);
  await choose(root);
  assert.equal((await setup(edit)).status, 409);
  assert.equal((await (await request(path + '/codex')).json()).cwd, root);
  assert.equal((await (await request('projects/' + linked.id + '/codex')).json()).cwd, folder);
  assert.equal(await readFile(file, 'utf8'), 'original');
  assert.equal((await projects()).length, 2);
  assert.equal((await (await setup({ direction: 'next' })).json()).onboarding, 'connect');
  const grant = await (await request(path + '/connections', { name: 'Test', permission: 'read' })).json();
  assert.equal((await request(path + '/items', story)).status, 409);
  const connect = token => fetch(server.url + '/mcp', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  });
  assert.equal((await connect('invalid')).status, 401);
  assert.equal((await projects())[0].onboarding, 'connect');
  const generate = async permission => {
    const response = await request(path + '/connections', { wizard: true, permission });
    assert.equal(response.status, 200);
    return response.json();
  };
  const discard = (entry, key = entry.discardKey, base = path) =>
    request(base + '/connections/' + entry.id + '/discard-unused', { discardKey: key });
  const first = await generate('read');
  const unrelated = await generate('edit');
  assert.equal((await discard(first, unrelated.discardKey)).status, 404);
  assert.equal((await discard(first, first.discardKey, 'projects/' + linked.id)).status, 404);
  assert.equal((await discard(grant, first.discardKey)).status, 404);
  assert.equal((await discard(first, '')).status, 400);
  const listed = await (await request(path + '/connections')).json();
  assert.ok(listed.every(row => !('discardKey' in row) && !('key_hash' in row)));
  assert.deepEqual(await (await discard(first)).json(), { discarded: true });
  assert.deepEqual(await (await discard(first)).json(), { discarded: true });
  assert.equal((await connect(first.token)).status, 401);
  const second = await generate('read');
  assert.ok(first.configuration !== second.configuration && first.id !== second.id);
  assert.deepEqual(await (await discard(second)).json(), { discarded: true });
  assert.equal((await connect(second.token)).status, 401);
  assert.equal((await projects())[0].onboarding, 'connect');
  assert.equal((await connect(unrelated.token)).status, 202);
  assert.deepEqual(await (await discard(unrelated)).json(), { discarded: false });
  assert.equal((await connect(unrelated.token)).status, 202);
  assert.equal((await connect(grant.token)).status, 202);
  assert.ok((await fetch(server.url + '/api/' + path + '/connections/' + unrelated.id, { method: 'DELETE', headers })).ok);
  assert.deepEqual((await projects()).map(p => p.onboarding), [null, 'repository']);
  assert.ok((await fetch(server.url + '/api/' + path + '/connections/' + grant.id, { method: 'DELETE', headers })).ok);
  assert.equal((await (await request(path + '/onboarding', {})).json()).onboarding, null);
  assert.equal((await back('connect')).status, 409);
  assert.equal((await setup(edit)).status, 409);
  assert.equal((await request(path + '/items', story)).status, 200);
});
