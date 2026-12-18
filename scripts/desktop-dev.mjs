import { fork, spawn } from 'node:child_process';
import { watch } from 'node:fs';

import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = new URL('../dev-server/', import.meta.url);
let backend, timer, stopping = false, ready = false, dirty = false, pending = false;

// Only launch URLs and reload commands go to the native window's private pipe.
function start(fresh = false) {
  dirty = ready = pending = false;
  backend = spawn(process.execPath, [fileURLToPath(new URL('desktop.mjs', source)), '--dev', ...(fresh ? ['--fresh-launch'] : [])], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'inherit', 'ipc'],
  });
  backend.stdout.pipe(process.stdout, { end: false });
  backend.on('message', message => {
    if (message === 'devpilot-api-ready') ready = true;
    if (message === 'devpilot-api-busy') pending = false;
  });
  backend.once('exit', code => {
    backend = undefined;
    if (stopping) return;
    if (code === 75 || dirty && !pending) start();
    else console.error('Desktop API stopped. Save a backend file to retry.');
  });
}

const watcher = watch(source, { recursive: true }, (_, name) => {
  if (name && (!/\.(mjs|js|json|sql)$/.test(name) || /\.test\.mjs$/.test(name) || name.startsWith('fixtures'))) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!backend) start();
    else dirty = true;
  }, 300);
});
const retry = setInterval(() => {
  if (!dirty || pending || !ready || !backend?.connected) return;
  pending = true;
  backend.send('devpilot-api-restart', error => { if (error) pending = false; });
}, 750);

start(true);
// desktop:prepare already supplied a working build for the initial launch.
const angular = fork(new URL('./desktop-angular.mjs', import.meta.url), [], {
  cwd: root, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
});
angular.on('message', message => {
  if (ready && !stopping && message === 'reload') console.log('reload');
});
angular.on('exit', () => {
  if (!stopping) console.error('Angular watcher stopped. Check the build errors above.');
});
function stop() {
  if (stopping) return;
  stopping = true;
  watcher.close();
  clearTimeout(timer);
  clearInterval(retry);
  angular.kill();
  backend?.stdin.end();
  setTimeout(() => backend?.kill(), 6500).unref();
}
process.stdin.once('end', stop);
process.stdin.resume();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
