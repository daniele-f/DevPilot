import { build } from 'esbuild';
import { copyFile, cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

if (Number(process.versions.node.split('.')[0]) !== 24) throw new Error('Use Node 24 to package DevPilot.');
const outdir = 'src-tauri/runtime';
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await cp('dist/desktop/browser', join(outdir, 'web'), { recursive: true });
await cp('dev-server/migrations', join(outdir, 'migrations'), { recursive: true });
await copyFile(process.execPath, join(outdir, process.platform === 'win32' ? 'node.exe' : 'node'));
await copyFile('dev-server/desktop.mjs', join(outdir, 'desktop.mjs'));
await build({
  entryPoints: ['dev-server/server.mjs', 'dev-server/preview-bootstrap.mjs', 'dev-server/preview-devpilot.mjs'],
  outdir, bundle: true, platform: 'node', target: 'node24', format: 'esm',
  outExtension: { '.js': '.mjs' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
