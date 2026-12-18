import { seedBoard } from './fixtures/connected-board.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile } from 'node:fs/promises';
import { Workspace } from './workspace.mjs';
import { CodexRuns } from './codex-runs.mjs';

test('validated preview starts emit once and rejected duplicate starts emit nothing', async () => {
  const { db, workspace, item } = await setup();
  const runs = new CodexRuns(db, workspace, [], { command: () => [process.execPath, '-e', 'setTimeout(()=>{},200)'] });
  try {
    const card = { path: process.cwd() };
    const first = runs.previews.start(item.id, card);
    await assert.rejects(runs.previews.start(item.id, card), /already has a preview/);
    await first;
    assert.equal(workspace.activity('owner', item.id).filter(event => event.kind === 'preview' && event.field === 'starting').length, 1);
    assert.equal(db.prepare('select count(*) as n from notes').get().n, 0);
  } finally { await runs.previews.close(); db.close(); }
});

async function setup(beforeMigration = false) {
  const db = new DatabaseSync(':memory:');
  db.exec('pragma foreign_keys=on');
  const directory = new URL('./migrations/', import.meta.url);
  for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql') && (!beforeMigration || name < '034_')).sort())
    db.exec(await readFile(new URL(name, directory), 'utf8'));
  db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
  const workspace = new Workspace(db);
  const project = seedBoard(workspace, 'owner', 'Previews');
  if (beforeMigration) {
    const item = { id: 'preview-story' };
    db.prepare(`insert into items(id,project_id,title,type,priority,status,created_at,updated_at)
      values(?,?,'Preview','task','medium','testing','2026-01-01','2026-01-01')`).run(item.id, project.id);
    return { db, workspace, project, item };
  }
  const item = workspace.saveItem('owner', project.id, { title: 'Preview', description: '', type: 'task', priority: 'medium', status: 'testing' });
  return { db, workspace, project, item };
}

test('preview lifecycle produces activities, no notes, and live revisions', async () => {
  const { db, workspace, project, item } = await setup();
  try {
    const runs = new CodexRuns(db, workspace, []);
    const revision = () => db.prepare('select revision from card_revisions where project_id=?').get(project.id).revision;
    const before = revision();
    for (const status of ['starting', 'running', 'stopped', 'failed'])
      runs.previews.onChange(item.id, { status, url: 'http://127.0.0.1:4321', error: 'Build failed\nDetails' });
    const events = workspace.activity('owner', item.id).filter(event => event.kind === 'preview');
    assert.deepEqual(events.map(event => event.field), ['starting', 'running', 'stopped', 'failed']);
    assert.ok(events.every(event => event.actor === 'codex' && event.actor_id === 'owner'));
    assert.equal(events[1].new_value, 'Card preview ready: http://127.0.0.1:4321');
    assert.equal(events[3].new_value, 'Card preview failed: Build failed\nDetails');
    assert.equal(db.prepare('select count(*) as n from notes').get().n, 0);
    assert.equal(revision(), before + 4);
  } finally { db.close(); }
});

test('migration preserves automated preview content and time, leaves user notes and unrelated automation', async () => {
  const { db, workspace, item } = await setup(true);
  try {
    const bodies = ['Starting a preview of codex/card-123.', 'Card preview ready: http://127.0.0.1:4321', 'Card preview stopped.', 'Card preview stopped: compiler failed\nfull diagnostic'];
    const insert = db.prepare('insert into notes(id,item_id,author,body,created_at) values(?,?,?,?,?)');
    bodies.forEach((body, index) => insert.run(`auto-${index}`, item.id, 'codex', body, `2026-01-01T00:00:0${index}.000Z`));
    insert.run('user', item.id, 'user', bodies[1], '2026-01-01');
    insert.run('other', item.id, 'codex', 'Preview investigation complete.', '2026-01-01');
    const sql = await readFile(new URL('./migrations/034_preview_activities.sql', import.meta.url), 'utf8');
    db.exec(sql);
    db.exec(sql);
    const events = db.prepare(`select actor,field,created_at,json_extract(new_value,'$') as new_value
      from item_activity where item_id=? and kind='preview' order by created_at,sequence`).all(item.id);
    assert.equal(events.length, 4);
    assert.deepEqual(events.map(event => event.new_value), bodies);
    assert.deepEqual(events.map(event => event.field), ['starting', 'running', 'stopped', 'failed']);
    events.forEach((event, index) => {
      assert.equal(event.actor, 'codex');
      assert.equal(event.created_at, `2026-01-01T00:00:0${index}.000Z`);
    });
    assert.deepEqual(db.prepare('select id from notes order by id').all().map(row => row.id), ['other', 'user']);
    assert.equal(db.prepare("select count(*) as n from item_activity where kind='note_deleted'").get().n, 0);
    assert.equal(db.prepare("select count(*) as n from note_events where operation='delete'").get().n, 4);
    workspace.asActor('user', () => db.prepare("delete from notes where id='user'").run(), 'owner');
    assert.equal(db.prepare(`select count(*) as n from item_activity
      where item_id=? and kind='note_deleted' and actor='user' and actor_id='owner'`).get(item.id).n, 1);
  } finally { db.close(); }
});
