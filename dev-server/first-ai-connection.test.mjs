import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile } from 'node:fs/promises';
import { CodexRuns } from './codex-runs.mjs';
import { Workspace } from './workspace.mjs';

test('legacy board migration retains cards and distinguishes unused grants from prior AI use', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('pragma foreign_keys=on');
  const migrations = new URL('./migrations/', import.meta.url);
  for (const name of (await readdir(migrations)).filter(n => n.endsWith('.sql') && n < '047_').sort())
    db.exec(await readFile(new URL(name, migrations), 'utf8'));
  db.exec("insert into users values ('u','dev','s','h')");
  for (const id of ['unused','used','revoked','turn','wizard']) {
    db.prepare("insert into projects values (?,'u',?,'2026')").run(id,id);
    db.prepare("insert into items(id,project_id,title,type,priority,status,created_at,updated_at) values (?,?,'Keep','idea','low','ideas','2026','2026')").run(id,id);
  }
  db.exec(`insert into ai_connections values ('a','unused','Test','read','x','2026',null,null),
    ('b','used','Test','read','y','2026','2026',null);
    insert into notes(id,item_id,body,created_at,author) values ('n','revoked','Retained','2026','codex');
    insert into codex_runs(id,item_id,project_id,cwd,turn_id,status,created_at,updated_at)
      values ('r','turn','turn','folder','turn-id','completed','2026','2026');
    insert into project_onboarding values ('wizard','codex');`);
  db.exec(await readFile(new URL('047_first_ai_connection.sql', migrations), 'utf8'));
  db.exec(await readFile(new URL('050_onboarding_details.sql', migrations), 'utf8'));
  db.exec(await readFile(new URL('053_project_repositories.sql', migrations), 'utf8'));
  const workspace = new Workspace(db);
  assert.deepEqual(workspace.projects('u').map(p => p.onboarding), ['locked',null,null,null,'codex']);
  db.exec('delete from ai_connections');
  assert.equal(workspace.items('u','used').length,1);
  assert.deepEqual(workspace.items('u','unused'),[]);
  db.exec("update items set next_actor='user'");
  const overview = new CodexRuns(db, workspace).overview('u');
  assert.deepEqual(overview.map(entry => entry.item.id).sort(), ['revoked','turn','used']);
  assert.throws(() => workspace.archiveItem('u','unused',true), /Connect AI/);
  assert.throws(() => workspace.deleteItem('u','unused'), /Connect AI/);
  db.exec("insert into project_ai_success(project_id,evidence) values ('unused','MCP initialized')");
  assert.equal(workspace.item('unused','u').title,'Keep');
  assert.equal(workspace.item('unused','u').archived_at,null);
});
