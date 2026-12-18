import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { Connections } from './connections.mjs';
import { Workspace } from './workspace.mjs';
import { LocalOAuth } from './oauth.mjs';

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('./migrations/', import.meta.url)).filter(file => file.endsWith('.sql') && !file.startsWith('031_')).sort()) {
    db.exec(readFileSync(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
  }
  db.exec("insert into users values ('owner','owner','salt','hash'),('other','other','salt','hash')");
  const workspace = new Workspace(db);
  const project = workspace.createProject('owner', 'Connections');
  const connections = new Connections(db, workspace, () => 'http://localhost/mcp');
  const oauth = new LocalOAuth(db, workspace, connections, () => 'http://localhost');
  db.exec(`insert into oauth_clients values ('client','{}')`);
  const create = permission => connections.create('owner', project.id, { name: permission, permission });
  return { db, workspace, project, connections, oauth, create };
}

test('revocation deletes only the owned project connection and all its OAuth credentials', async () => {
  const { db, workspace, project, connections, oauth, create } = fixture();
  try {
    const removed = create('edit');
    const active = create('read');
    assert.throws(() => connections.changeAccess('other', project.id, removed.id, { expected: 'edit', permission: 'read' }), { status: 404 });
    assert.equal(connections.authorize('Bearer ' + removed.token).permission, 'edit');
    const tokens = oauth.issue('client', removed.id, 'http://localhost/mcp');
    const next = await oauth.exchangeRefreshToken({ client_id: 'client' }, tokens.refresh_token);
    const otherProject = workspace.createProject('owner', 'Other');
    assert.throws(() => connections.revoke('other', project.id, removed.id), { status: 404 });
    assert.throws(() => connections.revoke('owner', otherProject.id, removed.id), { status: 404 });
    assert.equal(connections.authorize(`Bearer ${removed.token}`).id, removed.id);
    connections.revoke('owner', project.id, removed.id);
    assert.equal(db.prepare('select * from ai_connections where id=?').get(removed.id), undefined);
    assert.deepEqual(connections.list('owner', project.id).map(c => c.id), [active.id]);
    assert.equal(connections.authorize(`Bearer ${active.token}`).permission, 'read');
    assert.throws(() => connections.authorize(`Bearer ${removed.token}`), { status: 401 });
    assert.throws(() => oauth.authorizeAccess(`Bearer ${next.access_token}`), { status: 401 });
    await assert.rejects(oauth.exchangeRefreshToken({ client_id: 'client' }, next.refresh_token));
    for (const table of ['oauth_tokens', 'oauth_consumed_refresh']) {
      assert.equal(db.prepare(`select count(*) as n from ${table}`).get().n, 0);
    }
  } finally { db.close(); }
});

test('cleanup migration deletes historical revocations and preserves active records and credentials', () => {
  const { db, create, oauth } = fixture();
  try {
    const removed = create('edit');
    const active = [create('read'), create('edit')];
    for (const connection of [removed, ...active]) oauth.issue('client', connection.id, 'http://localhost/mcp');
    db.prepare('update ai_connections set revoked_at=? where id=?').run('2026-11-15', removed.id);
    const before = db.prepare('select * from ai_connections where revoked_at is null order by id').all();
    const tokensBefore = db.prepare('select * from oauth_tokens where connection_id<>? order by token_hash').all(removed.id);
    db.exec(readFileSync(new URL('./migrations/031_remove_revoked_connections.sql', import.meta.url), 'utf8'));
    assert.deepEqual(db.prepare('select * from ai_connections order by id').all(), before);
    assert.deepEqual(db.prepare('select * from oauth_tokens order by token_hash').all(), tokensBefore);
  } finally { db.close(); }
});
