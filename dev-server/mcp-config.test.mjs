import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, renameSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile, link, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLocalServer } from './server.mjs';
import { personalMcpInstaller } from './mcp-config.mjs';

for (const desktop of [false, true]) test('wizard installation, desktop=' + desktop, async t => {
  const root = await mkdtemp(join(tmpdir(), 'dp-install-'));
  let server = await startLocalServer({ port: 0, databasePath: join(root,'db.sqlite'),
    desktopRequest: desktop ? async () => false : undefined, installMcp: personalMcpInstaller(root) });
  t.after(async () => { await server.close(); await rm(root,{ recursive:true, force:true }); });
  const headers = { 'X-DevPilot-Local':'1', 'Content-Type':'application/json' };
  const request = (path, body) => fetch(server.url + '/api/' + path, {
    headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body),
  });
  const login = await request('auth/login', { username:'dev', password:'dev' });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  const project = await (await request('projects',{ name:'Install',location:{mode:'existing',path:root} })).json();
  const base = 'projects/' + project.id;
  const reachConnectionStep = async path => {
    const { cwd } = await (await request(path + '/codex')).json();
    const saved = await fetch(server.url + '/api/' + path + '/codex/repository', {
      method: 'PUT', headers, body: JSON.stringify({ cwd, mode: 'direct', status: 'none' }),
    });
    assert.equal(saved.status, 200);
    const advance = async direction => (await (await request(path + '/onboarding', { direction })).json()).onboarding;
    assert.equal(await advance('repository'), 'codex');
    assert.equal(await advance('next'), 'connect');
  };
  await reachConnectionStep(base);
  const generate = async permission => (await request(base + '/connections',{wizard:true,permission})).json();
  const install = ({id, token, discardKey}, extra={}) =>
    request(base + '/connections/' + id + '/install',{token, discardKey, ...extra});
  const discard = ({id,discardKey}) => request(base + '/connections/' + id + '/discard-unused',{discardKey});
  const persisted = id => {
    const db = new DatabaseSync(join(root,'db.sqlite'), {readOnly:true});
    try {
      assert.equal(db.prepare('select count(*) as n from wizard_connection_keys where connection_id=?').get(id).n,0);
      return !!db.prepare('select 1 from ai_connections where id=?').get(id);
    } finally { db.close(); }
  };
  const first = await generate('read');
  assert.equal(persisted(first.id),false);
  const folder = join(root,'.codex');
  const file = join(folder,'config.toml');
  const read = () => readFile(file,'utf8');
  if (!desktop) {
    assert.equal((await install(first)).status,403);
    await assert.rejects(read(),{code:'ENOENT'});
    return;
  }
  const cookie = headers.Cookie;
  delete headers.Cookie;
  assert.equal((await install(first)).status,401);
  headers.Cookie = cookie;
  const other = await (await request('projects',{name:'Other',location:{mode:'existing',path:root}})).json();
  await reachConnectionStep('projects/' + other.id);
  assert.equal((await request('projects/' + other.id + '/connections/' + first.id + '/install',
    {token:first.token,discardKey:first.discardKey})).status,404);
  let second = await generate('edit');
  assert.equal((await install(first,{path:'elsewhere'})).status,400);
  assert.equal((await install(first,{token:second.token})).status,409);
  assert.equal((await install(first,{discardKey:second.discardKey})).status,404);
  await mkdir(folder);
  await writeFile(file,'private = "bad');
  const bad = await install(first);
  assert.equal(bad.status,409);
  assert.ok(!(await bad.text()).includes('private'));
  await writeFile(file, '# valid');
  await link(file,join(root,'linked'));
  assert.equal((await install(first)).status,409);
  await unlink(file);
  const original = '# keep\r\nmodel = "example"\r\n[mcp_servers.other]\r\ncommand = "other"\r\n';
  await writeFile(file,original);
  for (let i=0;i<2;i++) {
    assert.deepEqual(await (await install(first)).json(),{installed:true});
    assert.ok(await read() === original + '\r\n' + first.configuration.replaceAll('\n','\r\n'));
  }
  assert.equal((await install(second)).status,409);
  assert.equal((await (await request(base + '/connections')).json()).some(row => row.id === second.id),false);
  second = await generate('edit');
  assert.equal((await (await request('projects')).json())[0].onboarding,'connect');
  const saved = await read();
  await writeFile(file,saved + 'enabled = true\r\n');
  assert.equal((await discard(first)).status,409);
  assert.ok(await read() === saved + 'enabled = true\r\n');
  await writeFile(file,saved);
  assert.deepEqual(await (await discard(first)).json(),{discarded:true});
  assert.equal(await read(),original);
  assert.equal((await install(first)).status,409);
  for (const eol of ['\n', '\r\n']) {
    const baseText = '# existing' + eol + 'name = "keep"';
    for (const [source, added] of [
      [baseText, eol.repeat(2)], [baseText + eol, eol],
      [baseText + eol.repeat(2), ''], [baseText + eol.repeat(4), ''],
      [baseText + eol + '  ' + eol, ''], [baseText + eol + '  ', eol],
    ]) {
      const entry = await generate('read');
      await writeFile(file, source);
      assert.equal((await install(entry)).status,200);
      assert.ok(await read() === source + added + entry.configuration.replaceAll('\n', eol));
      assert.equal((await install(entry)).status,200);
      assert.deepEqual(await (await discard(entry)).json(),{discarded:true});
      assert.equal(await read(),source);
    }
    const manual = await generate('read');
    const before = baseText + eol.repeat(3);
    await writeFile(file, before + manual.configuration.replaceAll('\n', eol));
    assert.equal((await install(manual)).status,200);
    assert.deepEqual(await (await discard(manual)).json(),{discarded:true});
    assert.equal(await read(),before);
  }
  const empty = await generate('read');
  await writeFile(file,'');
  assert.equal((await install(empty)).status,200);
  assert.ok(await read() === empty.configuration);
  assert.deepEqual(await (await discard(empty)).json(),{discarded:true});
  assert.equal(await read(),'');
  await unlink(file);
  assert.equal((await install(second)).status,200);
  const connect = token => fetch(server.url + '/mcp', {
    method:'POST', headers:{ Authorization:'Bearer ' + token,'Content-Type':'application/json',
      Accept:'application/json, text/event-stream' },
    body:JSON.stringify({ jsonrpc:'2.0', method:'notifications/initialized' }),
  });
  assert.equal((await connect(first.token)).status,401);
  assert.equal(persisted(second.id),false);
  const call = (token,method,params) => fetch(server.url + '/mcp', {
    method:'POST', headers:{ Authorization:'Bearer ' + token,'Content-Type':'application/json',
      Accept:'application/json, text/event-stream' },
    body:JSON.stringify({jsonrpc:'2.0', id:1, method, params}),
  });
  assert.equal((await call(second.token,'tools/list',{})).status,401);
  assert.ok((await call(second.token,'initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'test',version:'1'}})).ok);
  assert.equal(persisted(second.id),false);
  assert.ok((await connect(second.token)).ok);
  assert.equal(persisted(second.id),true);
  assert.deepEqual(await (await discard(second)).json(),{discarded:false});
  assert.ok(await read() === second.configuration);
  assert.equal((await (await request('projects')).json())[0].onboarding,null);
  const listIds = async () => (await (await request(base + '/connections')).json()).map(row => row.id);
  const settingsGrant = async permission => (await request(base + '/connections',{settingsSetup:true,permission})).json();
  const abandon = ({id,discardKey}) => request(base + '/connections/' + id + '/abandon',{discardKey});
  for (const permission of ['read','edit']) {
    const draft = await settingsGrant(permission);
    assert.equal((await abandon({...draft,discardKey:second.discardKey})).status,404);
    assert.deepEqual(await (await abandon(draft)).json(),{discarded:true});
    assert.equal((await listIds()).includes(draft.id),false);
    assert.equal((await connect(draft.token)).status,401);
  }
  const pasted = await settingsGrant('edit');
  await writeFile(file,second.configuration + pasted.configuration);
  assert.deepEqual(await (await abandon(pasted)).json(),{discarded:false});
  assert.equal(persisted(pasted.id),false);
  assert.deepEqual(await (await discard(pasted)).json(),{discarded:true});
  const conflict = await settingsGrant('read');
  const blocked = await install(conflict);
  assert.equal(blocked.status,409);
  const warning = await blocked.json();
  assert.match(warning.message,/already configured/);
  assert.equal(warning.discarded,true);
  assert.equal((await listIds()).includes(conflict.id),false);
  assert.equal((await connect(conflict.token)).status,401);
  assert.ok(await read() === second.configuration);
  assert.deepEqual(await (await discard(conflict)).json(),{discarded:true});
  await writeFile(file,'# preserve');
  for (const permission of ['read','edit']) {
    const draft = await settingsGrant(permission);
    assert.equal((await install(draft,{discardKey:second.discardKey})).status,404);
    assert.deepEqual(await (await install(draft)).json(),{installed:true});
    assert.deepEqual(await (await install(draft)).json(),{installed:true});
    assert.deepEqual(await (await abandon(draft)).json(),{discarded:false});
    assert.ok(await read() === '# preserve\n\n' + draft.configuration);
    assert.deepEqual(await (await discard(draft)).json(),{discarded:true});
    assert.equal(await read(),'# preserve');
    assert.equal((await install(draft)).status,409);
  }
  const used = await settingsGrant('read');
  assert.equal((await install(used)).status,200);
  assert.ok((await connect(used.token)).ok);
  assert.deepEqual(await (await abandon(used)).json(),{discarded:false});
  assert.deepEqual(await (await discard(used)).json(),{discarded:false});
  assert.ok((await read()).endsWith(used.configuration));
  assert.equal((await install(used)).status,409);
  await writeFile(file,second.configuration);
  const baseline = await listIds();
  for (const permission of ['read','edit','edit','read']) {
    const draft = await settingsGrant(permission);
    assert.ok(draft.discardKey);
    assert.equal((await listIds()).includes(draft.id),false);
    assert.equal((await discard({...draft,discardKey:used.discardKey})).status,404);
    await writeFile(file,second.configuration + draft.configuration);
    assert.deepEqual(await (await discard(draft)).json(),{discarded:true});
    assert.ok(await read() === second.configuration);
    assert.deepEqual(await listIds(),baseline);
    assert.equal((await connect(draft.token)).status,401);
  }
  const expires = await settingsGrant('edit');
  assert.equal(persisted(expires.id),false);
  await server.close();
  const legacy = new DatabaseSync(join(root,'db.sqlite'));
  const insert = legacy.prepare("insert into ai_connections values (?, ?, ?, 'read', ?, '2026', null, null)");
  insert.run('old-draft',project.id,'Codex Desktop','draft-hash');
  insert.run('oauth',project.id,'Codex Desktop','oauth-hash');
  insert.run('unrelated',project.id,'Other client','other-hash');
  legacy.exec("insert into oauth_project_consent values ('oauth','read'); insert into wizard_connection_keys(connection_id,key_hash) values ('old-draft','key')");
  legacy.close();
  server = await startLocalServer({ port:0,databasePath:join(root,'db.sqlite'), desktopRequest:async()=>false,
    installMcp:personalMcpInstaller(root), migrateDesktopDrafts:true });
  assert.equal(persisted('old-draft'),false);
  assert.equal(persisted('oauth'),true);
  assert.equal(persisted('unrelated'),true);
  assert.equal(persisted(second.id),true);
  assert.equal((await connect(expires.token)).status,401);
  assert.ok((await connect(second.token)).ok);
  assert.equal(persisted(expires.id),false);
  await writeFile(file,second.configuration.replace(/http:\/\/127\.0\.0\.1:\d+/,server.url));
  const grant = async id => (await request('projects/' + id + '/connections',{name:'Manual',permission:'read'})).json();
  const manual = await grant(project.id);
  const custom = await grant(project.id);
  const missing = await grant(project.id);
  const keep = await grant(other.id);
  const unrelated = '# preserve\n' + keep.configuration;
  const customized = custom.configuration + 'enabled = true\n';
  const installed = unrelated + await read() + manual.configuration + customized;
  await writeFile(file, installed);
  const remove = (id, auth=headers) => fetch(server.url + '/api/projects/' + id,{method:'DELETE',headers:auth});
  assert.equal((await remove(project.id,{'X-DevPilot-Local':'1'})).status,401);
  assert.ok(await read() === installed);
  assert.equal((await remove('missing')).status,404);
  assert.ok(await read() === installed);
  const deleted = await remove(project.id);
  assert.equal(deleted.status,200);
  assert.deepEqual(await deleted.json(),{cleanupHeaders:[custom.configuration.split('\n')[0]]});
  assert.ok(await read() === unrelated + customized);
  for (const entry of [manual,custom,missing,second]) assert.equal((await connect(entry.token)).status,401);
  assert.ok((await connect(keep.token)).ok);
  const lock = join(folder,'.devpilot-config.lock');
  await writeFile(lock,'busy');
  const failed = await remove(other.id);
  assert.equal(failed.status,200);
  assert.deepEqual(await failed.json(),{cleanupHeaders:[keep.configuration.split('\n')[0]]});
  assert.equal((await connect(keep.token)).status,401);
  assert.ok(await read() === unrelated + customized);
  await unlink(lock);
  await unlink(file);
  const emptyProject = await (await request('projects',{name:'Empty',location:{mode:'existing',path:root}})).json();
  await grant(emptyProject.id);
  assert.equal(await (await remove(emptyProject.id)).json(),null);
  await assert.rejects(read(),{code:'ENOENT'});
});

test('atomic replacement retries sharing failures and never overwrites concurrent edits', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dp-sharing-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const folder = join(root,'.codex');
  await mkdir(folder);
  const file = join(folder,'config.toml');
  await writeFile(file, '# original\n');
  const change = {id:'test', token:'fake', url:'http://localhost/mcp', otherIds:[]};
  const busy = () => { throw Object.assign(new Error('private data'), {code:'EPERM'}); };
  assert.throws(() => personalMcpInstaller(root, busy)(change), error =>
    error.status === 409 && error.message.includes('replace config.toml (EPERM)') && !error.message.includes('private data'));
  assert.equal(await readFile(file,'utf8'), '# original\n');
  assert.deepEqual(readdirSync(folder), ['config.toml']);
  const race = personalMcpInstaller(root, () => {
    writeFileSync(file, '# edited\n');
    busy();
  });
  assert.throws(() => race(change), /settings changed/);
  assert.equal(await readFile(file,'utf8'), '# edited\n');
  let attempts = 0;
  personalMcpInstaller(root, (temp, target) => {
    if (++attempts === 1) busy();
    renameSync(temp, target);
  })(change);
  assert.equal(attempts, 2);
  assert.ok((await readFile(file,'utf8')).startsWith('# edited\n\n[mcp_servers.devpilot_test]'));
  assert.deepEqual(readdirSync(folder), ['config.toml']);
  const lock = join(folder,'.devpilot-config.lock');
  await writeFile(lock,'other setup');
  assert.throws(() => personalMcpInstaller(root)(change), /setup lock .*EEXIST/);
  assert.equal(await readFile(lock,'utf8'), 'other setup');
});

for (const shared of [true, false]) test('Windows editor permits replacement: ' + shared,
  { skip: process.platform !== 'win32' }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'dp-editor-'));
    const folder = join(root, '.codex');
    await mkdir(folder);
    const file = join(folder, 'config.toml');
    const original = '# original\r\n';
    await writeFile(file, original);
    const editor = spawn(join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', `
        $ErrorActionPreference = 'Stop'
        $h = [IO.File]::Open($env:DP_TEST_FILE, 'Open', 'Read', [IO.FileShare][int]$env:DP_TEST_SHARE)
        try { [Console]::WriteLine('ready'); [void][Console]::ReadLine() } finally { $h.Dispose() }
      `], { windowsHide: true, env: { ...process.env, DP_TEST_FILE: file, DP_TEST_SHARE: shared ? '7' : '3' } });
    const closed = once(editor, 'close');
    t.after(async () => {
      editor.stdin.end();
      await closed;
      await rm(root, {recursive:true, force:true});
    });
    const ready = await Promise.race([once(editor.stdout, 'data'), closed]);
    assert.equal(String(ready[0]).trim(), 'ready');
    const install = () => personalMcpInstaller(root)({
      id:'test', token:'fake', url:'http://localhost/mcp', otherIds:[],
    });
    if (shared) {
      install();
      assert.ok((await readFile(file, 'utf8')).startsWith(original + '\r\n[mcp_servers.devpilot_test]'));
    } else {
      assert.throws(install, /Another app has locked config.toml/);
      assert.equal(await readFile(file, 'utf8'), original);
    }
    assert.deepEqual(readdirSync(folder), ['config.toml']);
  });
