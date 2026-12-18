import test from 'node:test';
import assert from 'node:assert/strict';
import { openPersonalConfig } from './personal-config.mjs';
import { startLocalServer } from './server.mjs';

const home = 'C:\\Users\\Test User';
const env = { LOCALAPPDATA: home + '\\AppData\\Local', ProgramFiles: 'C:\\Program Files', SystemRoot: 'C:\\Windows' };
const inspect = async path => ({
  isDirectory: () => path === home + '\\.codex',
  isFile: () => path === home + '\\.codex\\config.toml',
  isSymbolicLink: () => false,
});

test('uses the Windows file association and only falls back for ERROR_NO_ASSOCIATION', async () => {
  const calls = [];
  const file = home + '\\.codex\\config.toml';
  const open = async (...args) => calls.push(args);
  const run = async (executable, args, options) => {
    assert.ok(executable.endsWith('powershell.exe'));
    assert.equal(options.env.DEVPILOT_PERSONAL_CONFIG, file);
    assert.ok(!args.join(' ').includes(file));
    assert.match(args.at(-1), /UseShellExecute = \$true/);
    assert.match(args.at(-1), /NativeErrorCode -eq 1155/);
    calls.push('association');
  };
  const options = { platform: 'win32', home, env, inspect, open, run };
  await openPersonalConfig(options);
  assert.deepEqual(calls, ['association']);
  const failure = code => async () => { throw Object.assign(new Error(), { code }); };
  for (const code of [1, 5, 'ENOENT'])
    await assert.rejects(openPersonalConfig({ ...options, run: failure(code) }), { status: 503 });
  assert.deepEqual(calls, ['association']);
  await openPersonalConfig({ ...options, run: failure(1155) });
  assert.deepEqual(calls[1], ['C:\\Windows\\System32\\notepad.exe', file]);
  await assert.rejects(openPersonalConfig({ ...options, run: failure(1155), open: failure(1) }), { status: 503 });
  await assert.rejects(openPersonalConfig({ ...options, platform: 'linux' }), { status: 400 });
  await assert.rejects(openPersonalConfig({ ...options, inspect: failure('ENOENT') }), { status: 400 });
  await assert.rejects(openPersonalConfig({ ...options, inspect: async path => ({ ...await inspect(path), isSymbolicLink: () => true }) }), { status: 400 });
  assert.equal(calls.length, 2);
});
for (const desktop of [false, true]) test('open configuration requires desktop and sign-in, desktop=' + desktop, async t => {
  let opened = 0;
  const server = await startLocalServer({
    port: 0, databasePath: ':memory:',
    desktopRequest: desktop ? async () => false : undefined,
    openConfig: async (...args) => { assert.deepEqual(args, []); opened++; },
  });
  t.after(() => server.close());
  const headers = { 'X-DevPilot-Local': '1', 'Content-Type': 'application/json' };
  const post = (path, body = {}) => fetch(server.url + '/api/' + path, { method: 'POST', headers, body: JSON.stringify(body) });
  const path = 'connections/open-config';
  assert.equal((await post(path)).status, 401);
  const login = await post('auth/login', { username: 'dev', password: 'dev' });
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await post(path, { path: 'other', command: 'other' })).status, desktop ? 400 : 404);
  assert.equal((await post(path + '?path=other')).status, desktop ? 400 : 404);
  assert.equal(opened, 0);
  const response = await post(path);
  assert.equal(response.status, desktop ? 200 : 404);
  if (desktop) assert.equal(await response.json(), null);
  assert.equal(opened, desktop ? 1 : 0);
});
