// Runs the selected worktree's API and frontend, with a separate SQLite snapshot
// and dynamic API proxy. This deliberately bypasses the normal singleton launcher.
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [folder, port, host, data, databasePath] = process.argv.slice(2);
const { startLocalServer } = await import(pathToFileURL(join(folder, 'dev-server/server.mjs')).href);
const api = await startLocalServer({ port: 0, databasePath, browserOrigin: `http://${host}:${port}`, sessionCookie: `devpilot_preview_${port}`,
  previewStoryNumber: Number(process.env.DEVPILOT_PREVIEW_STORY_NUMBER) || null });
const proxy = join(data, 'proxy.json');
await writeFile(proxy, JSON.stringify({ '/api/**': { target: api.url, secure: false, changeOrigin: true } }));
const frontend = spawn(process.execPath, [join(folder, 'node_modules/@angular/cli/bin/ng.js'), 'serve', '--host', host, '--port', port, '--proxy-config', proxy], {
  cwd: folder, windowsHide: true, stdio: 'inherit',
});
frontend.on('error', async error => { console.error(error.message); await api.close(); process.exit(1); });
frontend.on('exit', async code => { await api.close(); process.exit(code ?? 1); });
