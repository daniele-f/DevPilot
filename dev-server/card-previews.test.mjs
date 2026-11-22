import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { CardPreviews } from './card-previews.mjs';
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, rmdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const fixture = fileURLToPath(new URL('./fixtures/preview-server.mjs', import.meta.url));
const wait = async (service, id, status) => {
  for (let n = 0; n < 400; n++) {
    const value = service.state(id);
    if (value.status === status) return value;
    if (value.status === 'failed' && status !== 'failed') assert.fail(value.error);
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  assert.fail(JSON.stringify(service.state(id)));
};
test('preview children have independent addresses and stop independently', async t => {
  const service = new CardPreviews({ command: (card, port) => [process.execPath, fixture, String(port)] });
  t.after(() => service.close());
  const card = { path: process.cwd(), root: process.cwd() };
  await Promise.all([service.start('a', card), service.start('b', card)]);
  const a = await wait(service, 'a', 'running'), b = await wait(service, 'b', 'running');
  assert.notEqual(a.url, b.url);
  assert.equal((await fetch(a.url)).status, 200);
  await service.stop('a');
  assert.equal(service.state('a').status, 'stopped');
  assert.equal((await fetch(b.url)).status, 200);
  await assert.rejects(fetch(a.url));
});

async function previewProject(t, ignores = 'node_modules/\n') {
  const folder = await mkdtemp(join(tmpdir(), 'dp-preview-'));
  const service = new CardPreviews();
  t.after(async () => { await service.close(); await rm(folder, { recursive: true, force: true }); });
  execFileSync('git', ['init'], { cwd: folder, windowsHide: true, stdio: 'ignore' });
  await writeFile(join(folder, '.gitignore'), ignores);
  await writeFile(join(folder, 'package.json'), JSON.stringify({ name: 'backend-preview-fixture', version: '1.0.0', scripts: { dev: 'node server.mjs' } }));
  await writeFile(join(folder, 'package-lock.json'), JSON.stringify({ name: 'backend-preview-fixture', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'backend-preview-fixture', version: '1.0.0' } } }));
  await writeFile(join(folder, 'server.mjs'), "import {createServer} from 'node:http'; createServer((q,s)=>s.end('backend preview')).listen(Number(process.argv[process.argv.indexOf('--port')+1]), process.argv[process.argv.indexOf('--host')+1]);");
  return { folder, service };
}

async function linkDependencies(folder, { type = process.platform === 'win32' ? 'junction' : 'dir', hasMarker = true } = {}) {
  const shared = join(folder, 'shared');
  const modules = join(folder, 'node_modules');
  await mkdir(shared);
  await writeFile(join(shared, 'keep.txt'), 'shared data');
  if (hasMarker) await writeFile(join(shared, '.devpilot-dependencies'), 'shared marker');
  await symlink(shared, modules, type);
  return { shared, modules, target: await readlink(modules) };
}

test('default preview bootstrap installs private dependencies and serves a backend script', async t => {
  const { folder, service } = await previewProject(t);
  await service.start('default', { path: folder, root: folder });
  const running = await wait(service, 'default', 'running');
  assert.equal(await (await fetch(running.url)).text(), 'backend preview');
  assert.match(await readFile(join(folder, 'node_modules/.devpilot-dependencies'), 'utf8'), /^[a-f0-9]{64}$/);
  await service.stop('default');
  await assert.rejects(fetch(running.url));
  await writeFile(join(folder, 'package.json'), JSON.stringify({ name: 'backend-preview-fixture', version: '1.0.0', scripts: { dev: 'node -e "process.exit(7)"' } }));
  await service.start('default', { path: folder, root: folder });
  assert.match((await wait(service, 'default', 'failed')).error, /7|exited/);
});

for (const type of process.platform === 'win32' ? ['junction', 'dir'] : ['dir']) {
  test(`preview replaces an ignored shared dependency ${type} with a private directory`, async t => {
    const { folder, service } = await previewProject(t);
    let dependencies;
    try {
      dependencies = await linkDependencies(folder, { type });
    } catch (error) {
      if (process.platform === 'win32' && type === 'dir' && error.code === 'EPERM') {
        t.skip('Creating directory symlinks requires Windows Developer Mode or elevated privileges.');
        return;
      }
      throw error;
    }
    const { shared, modules } = dependencies;
    await service.start('linked', { path: folder });
    const running = await wait(service, 'linked', 'running');
    assert.equal(await (await fetch(running.url)).text(), 'backend preview');
    assert.ok((await lstat(modules)).isDirectory());
    assert.match(await readFile(join(modules, '.devpilot-dependencies'), 'utf8'), /^[a-f0-9]{64}$/);
    assert.equal(await readFile(join(shared, 'keep.txt'), 'utf8'), 'shared data');
    assert.equal(await readFile(join(shared, '.devpilot-dependencies'), 'utf8'), 'shared marker');
  });
}

for (const { label, protection, ignores } of [
  { label: 'tracked descendant', protection: 'tracked' },
  { label: 'explicitly unignored directory', protection: 'non-ignored', ignores: '!node_modules/\n' },
  { label: 'directory with only its marker ignored', protection: 'non-ignored', ignores: 'node_modules/.devpilot-dependencies\n' },
]) {
  test(`preview preserves a dependency link with a ${label}`, async t => {
    const { folder, service } = await previewProject(t, ignores);
    if (protection === 'tracked') {
      await mkdir(join(folder, 'node_modules'));
      await writeFile(join(folder, 'node_modules', 'tracked.txt'), 'tracked dependency');
      execFileSync('git', ['add', '-f', '--', 'node_modules/tracked.txt'], { cwd: folder, windowsHide: true });
      await rm(join(folder, 'node_modules', 'tracked.txt'));
      await rmdir(join(folder, 'node_modules'));
    }
    const { shared, modules, target } = await linkDependencies(folder);
    await service.start('protected', { path: folder });
    assert.match((await wait(service, 'protected', 'failed')).error, new RegExp(protection));
    assert.ok((await lstat(modules)).isSymbolicLink());
    assert.equal(await readlink(modules), target);
    assert.equal(await readFile(join(shared, 'keep.txt'), 'utf8'), 'shared data');
    assert.equal(await readFile(join(shared, '.devpilot-dependencies'), 'utf8'), 'shared marker');
  });
}
test('preview recovery leaves a shared target without an install marker', async t => {
  const { folder, service } = await previewProject(t);
  const { shared } = await linkDependencies(folder, { hasMarker: false });

  await service.start('linked', { path: folder, root: folder });
  const running = await wait(service, 'linked', 'running');

  assert.equal(await (await fetch(running.url)).text(), 'backend preview');
  assert.equal(await readFile(join(shared, 'keep.txt'), 'utf8'), 'shared data');
  await assert.rejects(lstat(join(shared, '.devpilot-dependencies')), { code: 'ENOENT' });
});
test('duplicate starts reject and failed processes expose a retryable error', async t => {
  const service = new CardPreviews({ command: () => [process.execPath, '-e', 'process.exit(7)'] });
  t.after(() => service.close());
  const card = { path: process.cwd(), root: process.cwd() };
  const first = service.start('a', card);
  await assert.rejects(service.start('a', card), /already/i);
  await first;
  assert.match((await wait(service, 'a', 'failed')).error, /7/);
  await service.start('a', card);
  await wait(service, 'a', 'failed');
});
test('shutdown during port allocation does not launch a child', async () => {
  const service = new CardPreviews({ command: () => { assert.fail('Must not launch'); } });
  const start = service.start('a', { path: process.cwd() });
  await service.close();
  await start;
  assert.equal(service.state('a').status, 'stopped');
});
