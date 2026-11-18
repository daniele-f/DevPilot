// Runs the selected worktree's API and frontend, with a separate SQLite snapshot
// and dynamic API proxy. This deliberately bypasses the normal singleton launcher.
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startPreviewGuard } from './preview-guard.mjs';
import { previewRewrites } from './preview-rewrites.mjs';

const [folder, port, host, data, databasePath, sessionDatabasePath, context = 'null'] = process.argv.slice(2);
const { startLocalServer } = await import(pathToFileURL(join(folder, 'dev-server/server.mjs')).href);
const api = await startLocalServer({ port: 0, databasePath, sessionDatabasePath, previewContext: JSON.parse(context), browserOrigin: `http://${host}:${port}` });
const rewrites = sessionDatabasePath ? previewRewrites(sessionDatabasePath, `http://${host}:${port}`) : null;
const guard = await startPreviewGuard(api.url, { rewrites });
async function close() { await guard.close(); await rewrites?.close(); await api.close(); }
const proxy = join(data, 'proxy.json');
await writeFile(proxy, JSON.stringify({ '/api/**': { target: guard.url, secure: false, changeOrigin: true } }));
const frontend = spawn(process.execPath, [join(folder, 'node_modules/@angular/cli/bin/ng.js'), 'serve', '--host', host, '--port', port, '--proxy-config', proxy], {
  cwd: folder, windowsHide: true, stdio: 'inherit',
  // Angular's default disk cache is local-only. The bootstrap uses CI for npm,
  // but passing it to ng serve forces every restart to compile without cache.
  env: { ...process.env, CI: 'false', NG_CLI_ANALYTICS: 'false' },
});
frontend.on('error', async error => { console.error(error.message); await close(); process.exit(1); });
frontend.on('exit', async code => { await close(); process.exit(code ?? 1); });
