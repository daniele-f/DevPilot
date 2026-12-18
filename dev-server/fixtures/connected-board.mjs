import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Board tests start after onboarding. Historical migration fixtures also use
// this helper with schemas that predate the first-connection record.
export function seedBoard(workspace, owner, name) {
  const db = workspace.db;
  const id = randomUUID();
  db.prepare('insert into projects values (?,?,?,?)').run(id, owner, name, new Date().toISOString());
  if (db.prepare("select 1 from sqlite_master where name='project_ai_success'").get())
    db.prepare("insert into project_ai_success(project_id,evidence) values (?, 'fixture')").run(id);
  return db.prepare('select * from projects where id=?').get(id);
}

// Exercise the normal authenticated handshake, then remove the test token.
export async function connectBoard(request, project) {
  const call = async (...args) => {
    const response = await request(...args);
    return response instanceof Response ? response.json() : response?.body ?? response?.value ?? response;
  };
  const path = '/projects/' + project.id + '/connections';
  const { url } = await call('/connections/server', 'GET');
  const grant = await call(path, 'POST', { name: 'Board fixture', permission: 'read' });
  const result = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + grant.token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  });
  assert.equal(result.status, 202);
  await call(path + '/' + grant.id, 'DELETE');
}
