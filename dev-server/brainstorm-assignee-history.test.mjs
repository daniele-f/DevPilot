import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';

test('Brainstorm assignee handoffs update assignment without recording history', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort()) {
      db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
    }
    db.exec("insert into users values('owner','owner','salt','hash'); insert into projects(id,owner_id,name,created_at) values('project','owner','Project','now')");
    db.exec("insert into items(id,project_id,title,type,priority,status,created_at,updated_at) values('card','project','Card','task','medium','brainstorm','now','now')");
    const assignments = () => db.prepare("select * from item_activity where item_id='card' and field='next_actor'").all();
    for (const actor of ['codex', 'user', null]) {
      db.prepare("update items set next_actor=? where id='card'").run(actor);
      assert.equal(db.prepare("select next_actor from items where id='card'").get().next_actor, actor);
    }
    assert.equal(assignments().length, 0);
    db.exec("update items set title='Revised',next_actor='codex' where id='card'");
    assert.equal(assignments().length, 0);
    assert.equal(db.prepare("select count(*) as n from item_activity where field='title'").get().n, 1);
    db.exec("update items set status='todo',next_actor='user' where id='card'");
    assert.equal(assignments().length, 1);
    db.exec("update items set next_actor='codex' where id='card'");
    assert.equal(assignments().length, 2);
    db.exec("update items set status='brainstorm',next_actor='user' where id='card'");
    assert.equal(assignments().length, 3);
  } finally { db.close(); }
});
