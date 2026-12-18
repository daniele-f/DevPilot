import { seedBoard } from './fixtures/connected-board.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalServer } from './server.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from './workspace.mjs';

test('preview status reads live source runs, isolates owners, and requires authentication', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-preview-status-'));
  const livePath = join(directory, 'live.sqlite');
  const main = await startLocalServer({ port: 0, databasePath: livePath });
  const db = new DatabaseSync(livePath);
  const workspace = new Workspace(db);
  const project = seedBoard(workspace, 'local-dev', 'Source');
  const item = workspace.saveItem('local-dev', project.id, { title: 'Source card', description: '', type: 'task', priority: 'medium', status: 'in_progress' });
  const preview = await startLocalServer({ port: 0, databasePath: ':memory:', sessionDatabasePath: livePath,
    previewContext: { cardNumber: item.card_number, cardTitle: item.title, mainUrl: main.url } });
  t.after(async () => {
    await preview.close();
    db.close();
    await main.close();
    await rm(directory, { recursive: true, force: true });
  });
  const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
  assert.equal((await fetch(preview.url + '/api/preview-status', { headers })).status, 401);
  const login = await fetch(main.url + '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ username: 'dev', password: 'dev' }) });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  const status = async server => {
    const response = await fetch(server.url + '/api/preview-status', { headers });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal(await status(main), null);
  assert.equal(await status(preview), null);
  db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)')
    .run('source-run', item.id, project.id, directory, 'running', 'now', 'now');
  assert.deepEqual(await status(preview), { status: 'running', approval: false });
  db.prepare("update codex_runs set status='review' where id='source-run'").run();
  assert.deepEqual(await status(preview), { status: 'review', approval: false });
  db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)')
    .run('latest-run', item.id, project.id, directory, 'waiting', 'now', 'now');
  assert.deepEqual(await status(preview), { status: 'waiting', approval: false });
  db.prepare('update codex_runs set pending=? where id=?').run(JSON.stringify([{ kind: 'question' }]), 'latest-run');
  assert.deepEqual(await status(preview), { status: 'waiting', approval: false });
  db.prepare('update codex_runs set pending=? where id=?').run(JSON.stringify([{ kind: 'question' }, { kind: 'approval', params: { command: 'private command' } }]), 'latest-run');
  assert.deepEqual(await status(preview), { status: 'waiting', approval: true });
  db.prepare("update codex_runs set pending='[]', status='running' where id='latest-run'").run();
  assert.deepEqual(await status(preview), { status: 'running', approval: false });
  db.prepare("update codex_runs set status='waiting' where id='latest-run'").run();
  const other = workspace.saveItem('local-dev', project.id, { title: 'Unrelated card', description: '', type: 'task', priority: 'medium', status: 'in_progress' });
  db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)')
    .run('unrelated-run', other.id, project.id, directory, 'running', 'now', 'now');
  assert.deepEqual(await status(preview), { status: 'waiting', approval: false });
  db.prepare("insert into users values('other','other','salt','hash')").run();
  db.prepare("update projects set owner_id='other' where id=?").run(project.id);
  assert.equal(await status(preview), null);
});

test('preview identity describes its source card and is absent from the main workspace', async t => {
  const contexts = [null,
    { cardNumber:10000057, cardTitle:'Card A <draft>', mainUrl:'http://127.0.0.1:4200' },
    { cardNumber:10000058, cardTitle:'Card B', mainUrl:'http://100.66.101.70:4200' },
  ];
  for (const previewContext of contexts) {
    const api=await startLocalServer({port:0,databasePath:':memory:',previewContext});
    t.after(()=>api.close());
    const headers={'X-DevPilot-Local':'1','Content-Type':'application/json'};
    const denied=await fetch(api.url+'/api/preview-context',{headers});
    assert.equal(denied.status,401);
    const login=await fetch(api.url+'/api/auth/login',{method:'POST',headers,body:JSON.stringify({username:'dev',password:'dev'})});
    headers.Cookie=login.headers.get('set-cookie').split(';')[0];
    const response=await fetch(api.url+'/api/preview-context',{headers});
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),previewContext);
  }
});
