import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startPreviewGuard } from './preview-guard.mjs';

test('trusted preview gateway blocks workspace execution even for an older worktree API', async t => {
  let calls = 0;
  const upstream = createServer((req, res) => { calls++; res.end('snapshot'); });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const guard = await startPreviewGuard(`http://127.0.0.1:${upstream.address().port}`);
  t.after(async () => { await guard.close(); await new Promise(resolve => upstream.close(resolve)); });
  const denied = await fetch(guard.url + '/api/items/copied/codex', { method: 'POST', body: '{}' });
  assert.equal(denied.status, 403);
  assert.equal(calls, 0);
  for (const [method, path] of [['POST', '/api/auth/login'], ['POST', '/api/auth/logout'],
    ['POST', '/api/items/copied/fork'],
    ['POST', '/api/projects/copied/planning/resolve/draft'], ['DELETE', '/api/projects/copied/planning/resolve/draft'],
    ['GET', '/api/projects/copied/connections'], ['GET', '/api/connections/server']]) {
    assert.equal((await fetch(guard.url + path, { method })).status, 403, path);
  }
  assert.equal(calls, 0);
  const allowed = await fetch(guard.url + '/api/projects', { method: 'POST', body: '{}' });
  assert.equal(await allowed.text(), 'snapshot');
  assert.equal(calls, 1);
});
