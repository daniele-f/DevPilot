import { seedBoard } from './fixtures/connected-board.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
import { Workspace } from './workspace.mjs';

test('card title saves capitalise the initial letter and preserve unrelated legacy titles', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const directory = new URL('./migrations/', import.meta.url);
    for (const file of (await readdir(directory)).filter(file => file.endsWith('.sql')).sort())
      db.exec(await readFile(new URL(file, directory), 'utf8'));
    db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
    const workspace = new Workspace(db);
    const project = seedBoard(workspace, 'owner', 'Project');
    const draft = { title: '  fix API login  ', description: '', type: 'task', priority: 'medium', status: 'todo' };
    const item = workspace.saveItem('owner', project.id, draft);
    assert.equal(item.title, 'Fix API login');
    for (const [input, expected] of [['repair iOS API', 'Repair iOS API'], ['API login', 'API login'], ['écran API', 'Écran API'], ['𐐨 API', '𐐀 API'], ['123 API', '123 API']]) {
      assert.equal(workspace.saveItem('owner', project.id, { title: input }, item.id).title, expected);
    }
    assert.throws(() => workspace.saveItem('owner', project.id, { title: ' ' }, item.id));
    assert.throws(() => workspace.saveItem('owner', project.id, { title: 'ß' + 'a'.repeat(199) }, item.id));
    db.prepare('update items set title=? where id=?').run('legacy API title', item.id);
    assert.equal(workspace.item(item.id, 'owner').title, 'legacy API title');
    assert.equal(workspace.saveItem('owner', project.id, { status: 'testing' }, item.id).title, 'legacy API title');
    const legacy = workspace.item(item.id, 'owner');
    assert.equal(workspace.saveItem('owner', project.id, { ...legacy, description: 'Updated' }, item.id).title, 'legacy API title');
    assert.equal(workspace.saveItem('owner', project.id, { title: 'edited API title' }, item.id).title, 'Edited API title');
  } finally { db.close(); }
});
