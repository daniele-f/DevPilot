import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('DevPilot frontend can cache builds even when the parent runs in CI, without analytics prompts', t => {
  const folder = mkdtempSync(join(tmpdir(), 'dp-preview-env-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'dev-server'));
  mkdirSync(join(folder, 'node_modules/@angular/cli/bin'), { recursive: true });
  // Backend launcher fixtures: no Angular build or frontend test runner is used.
  writeFileSync(join(folder, 'dev-server/server.mjs'), `
    export async function startLocalServer() {
      return { url: 'http://127.0.0.1:12345', close: async () => {} };
    }
  `);
  writeFileSync(join(folder, 'node_modules/@angular/cli/bin/ng.js'), `
    console.log(JSON.stringify({ ci: process.env.CI, analytics: process.env.NG_CLI_ANALYTICS }));
  `);
  const result = spawnSync(process.execPath, [
    fileURLToPath(new URL('./preview-devpilot.mjs', import.meta.url)),
    folder, '12346', '127.0.0.1', folder, ':memory:', '', 'null',
  ], { env: { ...process.env, CI: '1', NG_CLI_ANALYTICS: 'true' }, encoding: 'utf8', timeout: 10000, windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout.trim()), { ci: 'false', analytics: 'false' });
});
