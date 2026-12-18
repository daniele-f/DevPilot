import { seedBoard, connectBoard } from './fixtures/connected-board.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
import { Workspace } from './workspace.mjs';
import { startLocalServer } from './server.mjs';

const draft = { title: 'Delete me', description: '', type: 'task', priority: 'medium', status: 'todo' };

test('permanent deletion checks ownership and archive state and clears related data only', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('pragma foreign_keys=on');
    for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort())
      db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
    db.exec("insert into users values('alice','alice','salt','hash'),('bob','bob','salt','hash')");
    const workspace = new Workspace(db);
    const project = seedBoard(workspace, 'alice', 'Deletion');
    const item = workspace.saveItem('alice', project.id, draft);
    const kept = workspace.saveItem('alice', project.id, { ...draft, title: 'Keep me' });
    const note = workspace.addNote('alice', item.id, 'Private note');
    db.prepare('insert into note_images values(?,?,?,?)').run('image', note.id, 'image/png', Buffer.from('image'));
    db.prepare('insert into brainstorm_threads(id,item_id,note_id,created_at) values(?,?,?,?)').run('thread', item.id, note.id, 'now');
    db.exec("insert into brainstorm_messages(thread_id,author,body,created_at) values('thread','user','Discussion','now')");
    db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)').run('run', item.id, project.id, '.', 'completed', 'now', 'now');
    assert.throws(() => workspace.deleteItem('alice', item.id), error => error.status === 400);
    assert.equal(workspace.item(item.id, 'alice').archived_at, null);
    workspace.archiveItem('alice', item.id, true);
    assert.throws(() => workspace.deleteItem('bob', item.id), error => error.status === 404);
    assert.equal(workspace.notes('alice', item.id).length, 1);
    assert.ok(db.prepare('select 1 from note_events where item_id=?').get(item.id));
    workspace.deleteItem('alice', item.id);
    assert.throws(() => workspace.item(item.id, 'alice'), error => error.status === 404);
    for (const table of ['notes', 'item_activity', 'codex_runs', 'brainstorm_threads', 'note_events'])
      assert.equal(db.prepare(`select count(*) as total from ${table} where item_id=?`).get(item.id).total, 0, table);
    assert.equal(db.prepare('select count(*) as total from note_images').get().total, 0);
    assert.equal(db.prepare('select count(*) as total from brainstorm_messages').get().total, 0);
    assert.equal(workspace.item(kept.id, 'alice').title, 'Keep me');
    assert.throws(() => workspace.deleteItem('alice', item.id), error => error.status === 404);
  } finally { db.close(); }
});

test('delete story API requires login and archive state and cannot restore a deleted story', async () => {
  const server = await startLocalServer({ databasePath: ':memory:', port: 0 });
  let cookie = '';
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(`${server.url}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1', Cookie: cookie },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, value: await response.json() };
  };
  try {
    assert.equal((await request('/items/missing', 'DELETE')).status, 401);
    await request('/auth/login', 'POST', { username: 'dev', password: 'dev' });
    const project = (await request('/projects', 'POST', { name: 'Deletion' })).value;
    await connectBoard(request, project);
    const item = (await request(`/projects/${project.id}/items`, 'POST', draft)).value;
    assert.equal((await request(`/items/${item.id}`, 'DELETE')).status, 400);
    await request(`/items/${item.id}/archive`, 'PATCH', { archived: true });
    await request(`/items/${item.id}/archive`, 'PATCH', { archived: false });
    assert.equal((await request(`/items/${item.id}`, 'DELETE')).status, 400, 'A restored story survives stale confirmation');
    await request(`/items/${item.id}/archive`, 'PATCH', { archived: true });
    assert.equal((await request(`/items/${item.id}`, 'DELETE')).status, 200);
    assert.deepEqual((await request(`/projects/${project.id}/items`)).value, []);
    assert.equal((await request(`/items/${item.id}/archive`, 'PATCH', { archived: false })).status, 404);
    assert.equal((await request(`/items/${item.id}`, 'DELETE')).status, 404);
  } finally { await server.close(); }
});
