import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const apiRestartExitCode = 75;

export function superviseLocalApi({
  entrypoint = fileURLToPath(new URL('../dev-server/server.mjs', import.meta.url)),
  cwd = process.cwd(),
  stdio = ['inherit', 'inherit', 'inherit'],
  interval = 2000,
  onExit,
}) {
  const git = (...args) => {
    const result = spawnSync('git', ['--no-optional-locks', ...args], { cwd, windowsHide: true, encoding: 'utf8' });
    return result.status === 0 ? result.stdout.trim() : null;
  };
  const backend = () => {
    if (git('symbolic-ref', '-q', 'HEAD') !== 'refs/heads/main') return null;
    return git('ls-tree', '-r', 'HEAD', '--', 'dev-server')
      ?.split('\n')
      .filter(line => !line.endsWith('.test.mjs') && !line.includes('\tdev-server/fixtures/'))
      .join('\n') ?? null;
  };
  const clean = () => git('status', '--porcelain', '--untracked-files=normal', '--', 'dev-server') === '';

  let runningBackend = backend();
  let child;
  let ready = false;
  let pending = false;
  let restarting = false;
  let stopped = false;
  let announced = false;
  function start() {
    const processChild = spawn(process.execPath, [entrypoint], { cwd, stdio: [...stdio, 'ipc'], windowsHide: true });
    child = processChild;
    ready = false;
    pending = false;
    processChild.on('message', message => {
      if (message === 'devpilot-api-ready') ready = true;
      if (message === 'devpilot-api-busy') pending = false;
    });
    processChild.once('error', error => { if (!stopped) onExit(error, 1); });
    processChild.once('exit', (code, signal) => {
      child = undefined;
      if (stopped) return;
      if (pending && code === apiRestartExitCode) restarting = true;
      else onExit(null, code ?? (signal ? 1 : 0));
    });
  }

  start();
  const timer = setInterval(() => {
    if (stopped || (!restarting && (!ready || pending || !child?.connected))) return;
    const currentBackend = backend();
    if (currentBackend === null) return;
    if (restarting) {
      if (!clean()) return;
      runningBackend = currentBackend;
      restarting = false;
      announced = false;
      console.log('Restarting the local DevPilot API.');
      start();
    } else if (runningBackend === null) runningBackend = currentBackend;
    else if (currentBackend !== runningBackend && clean()) {
      if (!announced) console.log('Local backend changes detected. The API will restart when idle.');
      announced = true;
      pending = true;
      child.send('devpilot-api-restart', error => { if (error) pending = false; });
    } else announced = false;
  }, interval);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
      return child;
    },
  };
}
