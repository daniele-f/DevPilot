import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { startLocalServer } from './server.mjs';

test('the authenticated usage endpoint returns the account windows by duration', async t => {
  const fixture = fileURLToPath(new URL('./fixtures/codex-app-server.mjs', import.meta.url));
  const server = await startLocalServer({
    databasePath: ':memory:', port: 0, codexCommand: [process.execPath, fixture],
  });
  t.after(() => server.close());
  const headers = { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1' };
  const path = server.url + '/api/codex/stats/usage';
  assert.equal((await fetch(path, { headers })).status, 401);
  const login = await fetch(server.url + '/api/auth/login', {
    method: 'POST', headers, body: JSON.stringify({ username: 'dev', password: 'dev' }),
  });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  const response = await fetch(path, { headers });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    fiveHour: { remainingPercent: 75, resetsAt: 1795644000 },
    weekly: { remainingPercent: 0, resetsAt: null },
  });
});

test('CPU counts standalone and launched Codex process trees once, scaled to host capacity', async () => {
  const { codexProcessStats } = await import('./codex-cpu.mjs');
  const process = (pid, parentPid, name, cpuMs = 0, startedAt = 1) => ({ pid, parentPid, name, cpuMs, startedAt });
  const previous = [
    process(5, 1, 'Codex.exe'), process(6, 5, 'codex.exe'), process(7, 6, 'node.exe'),
    process(8, 1, 'codex'), process(9, 1, 'codex-notes.exe'),
    process(10, 6, 'pwsh.exe', 800), process(12, 5, 'explorer.exe', 0, 0),
  ];
  const current = [
    process(5, 1, 'Codex.exe', 100), process(6, 5, 'codex.exe', 100), process(7, 6, 'node.exe', 100),
    process(8, 1, 'codex', 100), process(9, 1, 'codex-notes.exe', 100),
    process(10, 6, 'pwsh.exe', 900, 2), process(12, 5, 'explorer.exe', 500, 0),
  ];
  assert.equal(codexProcessStats(previous, current, 1000, 4).percent, 10);
  assert.equal(codexProcessStats([], [], 1000, 4).percent, 0);
});

test('preview sessions cannot read live host statistics', async t => {
  const server = await startLocalServer({
    databasePath: ':memory:', port: 0, previewContext: { cardNumber: 1 },
  });
  t.after(() => server.close());
  const headers = { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1' };
  const login = await fetch(server.url + '/api/auth/login', {
    method: 'POST', headers, body: JSON.stringify({ username: 'dev', password: 'dev' }),
  });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  for (const metric of ['usage', 'cpu']) {
    assert.equal((await fetch(server.url + '/api/codex/stats/' + metric, { headers })).status, 403);
  }
});

test('memory includes each current Codex process and child once, even when they started between samples', async () => {
  const { codexProcessStats } = await import('./codex-cpu.mjs');
  const previous = [{ pid: 1, parentPid: 0, name: 'Codex.exe', startedAt: 1, cpuMs: 0, memoryBytes: 100 }];
  const current = [
    { ...previous[0], cpuMs: 100, memoryBytes: 200 },
    { pid: 2, parentPid: 1, name: 'codex.exe', startedAt: 2, cpuMs: 10, memoryBytes: 300 },
    { pid: 3, parentPid: 2, name: 'node.exe', startedAt: 3, cpuMs: 10, memoryBytes: 400 },
    { pid: 4, parentPid: 0, name: 'codex', startedAt: 3, cpuMs: 10, memoryBytes: 500 },
    { pid: 5, parentPid: 0, name: 'other.exe', startedAt: 1, cpuMs: 10, memoryBytes: 600 },
  ];
  assert.deepEqual(codexProcessStats(previous, current, 1000, 4, 5600), { percent: 2.5, memoryBytes: 1400, memoryPercent: 25 });
  assert.equal(codexProcessStats(previous, current, 1000, 4, 0).memoryPercent, null);
  assert.deepEqual(codexProcessStats(previous, [], 1000, 4, 5600), { percent: 0, memoryBytes: 0, memoryPercent: 0 });
  current[2].memoryBytes = null;
  assert.deepEqual(codexProcessStats(previous, current, 1000, 4, 5600), { percent: 2.5, memoryBytes: null, memoryPercent: null });
});
