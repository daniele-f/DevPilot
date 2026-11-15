import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dependencyPlan, recordDependencies } from './preview-dependencies.mjs';

const [folder, mode, port, host, data, database, sessionDatabase = '', context = 'null'] = process.argv.slice(2);
// The IPC pipe closes even if the API crashes, so previews cannot become
// unmanageable orphans after an API restart.
function disconnected() {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(process.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else { try { process.kill(-process.pid, 'SIGKILL'); } catch { /* Already stopping. */ } }
  process.exit(1);
}
process.on('disconnect', disconnected);
async function run(command) {
  const child = spawn(command[0], command.slice(1), { cwd: folder, windowsHide: true, stdio: 'inherit' });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`Preview command exited (${code}).`)));
  });
}
function npm(args) {
  // Only fixed script names, switches, validated IP addresses and numeric ports
  // enter this Windows command line. The user path is supplied through cwd.
  return process.platform === 'win32' ? ['cmd.exe', '/d', '/s', '/c', `npm ${args.join(' ')}`] : ['npm', ...args];
}
try {
  const plan = dependencyPlan(folder);
  if (plan.install) {
    console.log('Installing private dependencies for this card preview…');
    await run(npm(plan.args));
    mkdirSync(join(folder, 'node_modules'), { recursive: true });
    recordDependencies(folder, plan.signature);
  }
  await run(mode === 'devpilot'
    ? [process.execPath, fileURLToPath(new URL('./preview-devpilot.mjs', import.meta.url)), folder, port, host, data, database, sessionDatabase, context]
    : npm(['run', mode, '--', '--host', host, '--port', port]));
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally {
  process.removeListener('disconnect', disconnected);
  if (process.connected) process.disconnect();
}
