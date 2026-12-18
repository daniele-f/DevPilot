import { connectBoard } from './fixtures/connected-board.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
import { Workspace } from './workspace.mjs';
import { startLocalServer } from './server.mjs';

test('viewing events retain ten visits independently per account and project', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('pragma foreign_keys=on');
    for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort())
      db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
    db.exec("insert into users values('alice','alice','salt','hash'),('bob','bob','salt','hash'); insert into projects(id,owner_id,name,created_at) values('p','alice','One','now'),('q','alice','Two','now'),('r','bob','Private','now')");
    const workspace = new Workspace(db);
    const draft = { title: 'Story', description: '', type: 'task', priority: 'medium', status: 'todo' };
    const first = workspace.saveItem('alice', 'p', draft);
    const second = workspace.saveItem('alice', 'p', draft);
    const other = workspace.saveItem('alice', 'q', draft);
    const privateStory = workspace.saveItem('bob', 'r', draft);
    workspace.recordStoryView('alice', 'p', first.id);
    workspace.archiveItem('alice', first.id, true);
    for (let i = 0; i < 11; i++) workspace.recordStoryView('alice', 'p', second.id);
    const events = workspace.storyViews('alice', 'p');
    assert.equal(events.length, 10);
    assert.ok(events.every(event => event.item_id === second.id && Number.isFinite(Date.parse(event.opened_at))));
    workspace.recordStoryView('alice', 'q', other.id);
    workspace.recordStoryView('bob', 'r', privateStory.id);
    assert.equal(workspace.storyViews('alice', 'q').length, 1);
    assert.equal(workspace.storyViews('bob', 'r').length, 1);
    assert.throws(() => workspace.storyViews('bob', 'p'), /Project not found/);
    assert.throws(() => workspace.recordStoryView('bob', 'p', first.id), /Project not found/);
    assert.throws(() => workspace.recordStoryView('alice', 'p', other.id), /Story not found/);
    assert.throws(() => workspace.recordStoryView('alice', 'p', 'missing'), /Item not found/);
    workspace.recordStoryView('alice', 'p', first.id);
    assert.equal(workspace.storyViews('alice', 'p')[0].item_id, first.id, 'Archived stories can be viewed');
    db.prepare('delete from items where id=?').run(first.id);
    assert.equal(workspace.storyViews('alice', 'p')[0].item_id, first.id, 'Deleted story events retain their original IDs');
    assert.equal(workspace.storyViews('alice', 'p').length, 10, 'Failed writes do not disturb retention');
    db.prepare("delete from projects where id='p'").run();
    assert.equal(db.prepare("select count(*) n from story_views where project_id='p'").get().n, 0);
  } finally { db.close(); }
});

test('account history is shared by separate authenticated API sessions', async () => {
  const server = await startLocalServer({ databasePath: ':memory:', port: 0 });
  try {
    const call = async (cookie, path, method = 'GET', value) => {
      const response = await fetch(server.url + '/api' + path, { method,
        headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-DevPilot-Local': '1' },
        ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
      return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], value: await response.json() };
    };
    const login = async () => (await call('', '/auth/login', 'POST', { username: 'dev', password: 'dev' })).cookie;
    const a = await login(), b = await login();
    const project = (await call(a, '/projects', 'POST', { name: 'History' })).value;
    await connectBoard(call.bind(null, a), project);
    const item = (await call(a, `/projects/${project.id}/items`, 'POST', { title: 'Viewed', description: '', type: 'task', priority: 'medium', status: 'todo' })).value;
    const path = `/projects/${project.id}/story-views`;
    assert.equal((await call('', path)).status, 401);
    assert.deepEqual((await call(b, path)).value, []);
    assert.equal((await call(a, path, 'POST', { item_id: item.id })).status, 200);
    assert.equal((await call(b, path)).value[0].item_id, item.id);
    assert.equal((await call(b, path, 'POST', { item_id: item.id })).status, 200);
    assert.equal((await call(a, path)).value.length, 2);
    assert.equal((await call(a, path, 'POST', { item_id: 'missing' })).status, 404);
    for (const item_id of [null, {}, '', 42])
      assert.equal((await call(a, path, 'POST', { item_id })).status, 400);
  } finally { await server.close(); }
});
