import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, isIP } from 'node:net';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { backup } from 'node:sqlite';
import { git } from './card-worktrees.mjs';
import { fail } from './workspace.mjs';
import { dependencyPlan } from './preview-dependencies.mjs';

async function port(host) {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, host, resolve); });
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}

function prepareDependencies(folder) {
  const modules = join(folder, 'node_modules');
  if (git(folder, 'ls-files', '--', 'node_modules')) {
    fail(409, 'Preview requires an untracked node_modules directory.');
  }
  if (lstatSync(modules, { throwIfNoEntry: false })?.isSymbolicLink()) {
    // Git can reject paths below a symlink. Move it aside while checking
    // ignore rules, then unlink only the link itself.
    const savedLink = join(folder, `.devpilot-dependency-link-${randomUUID()}`);
    renameSync(modules, savedLink);
    try {
      git(folder, 'check-ignore', '--', 'node_modules/');
      unlinkSync(savedLink);
    } catch (error) {
      renameSync(savedLink, modules);
      throw error;
    }
  }
  dependencyPlan(folder);
  git(folder, 'check-ignore', '--', 'node_modules/.devpilot-dependencies');
}

export class CardPreviews {
  entries = new Map();
  closing = false;
  constructor({ db, browserOrigin = '', command, onChange = () => {} } = {}) {
    this.db = db; this.command = command; this.onChange = onChange;
    this.mainUrl = browserOrigin ? new URL(browserOrigin).origin : 'http://127.0.0.1:4200';
    this.host = browserOrigin ? new URL(browserOrigin).hostname : '127.0.0.1';
    if (!isIP(this.host)) this.host = '127.0.0.1';
  }
  state(id) {
    const entry = this.entries.get(id);
    return entry ? { status: entry.status, url: entry.status === 'running' ? entry.url : '', error: entry.error ?? '' }
      : { status: 'stopped', url: '', error: '' };
  }
  changed(id) { this.onChange(id, this.state(id)); }
  async start(id, card) {
    if (this.closing) fail(409, 'DevPilot is shutting down.');
    if (['starting', 'running', 'stopping'].includes(this.entries.get(id)?.status)) fail(409, 'This card already has a preview.');
    const entry = { status: 'starting', error: '', cancelled: false };
    this.entries.set(id, entry);
    this.changed(id);
    try {
      let number;
      do { number = await port(this.host); } while ([...this.entries.values()].some(other => other !== entry && other.port === number && ['starting', 'running', 'stopping'].includes(other.status)));
      entry.port = number;
      entry.url = `http://${this.host}:${number}`;
      if (entry.cancelled || this.closing) return this.state(id);
      const command = this.command ? this.command(card, number) : await this.prepare(card, number, entry);
      if (entry.cancelled || this.closing) return this.state(id);
      const child = entry.child = spawn(command[0], command.slice(1), {
        cwd: card.path, windowsHide: true, detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, BROWSER: 'none', CI: '1', NPM_CONFIG_UPDATE_NOTIFIER: 'false' },
      });
      entry.exited = new Promise(resolve => child.once('close', resolve));
      let diagnostic = '';
      const failed = error => {
        if (entry.cancelled) return;
        entry.status = 'failed'; entry.error = error;
        this.changed(id);
      };
      for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { diagnostic = (diagnostic + chunk.toString()).slice(-2500); });
      child.once('error', error => failed(`Could not start preview: ${error.message}`));
      child.once('close', code => failed(`Preview exited (${code ?? 'signal'}). ${diagnostic}`));
      void (async () => {
        for (let n = 0; n < 2400 && entry.status === 'starting' && !entry.cancelled; n++) {
          try {
            const response = await fetch(entry.url, { signal: AbortSignal.timeout(500) });
            await response.body?.cancel();
            if (response.ok && entry.status === 'starting' && !entry.cancelled) {
              entry.status = 'running'; this.changed(id); return;
            }
          } catch { /* The server is still compiling or starting. */ }
          await new Promise(resolve => { entry.timer = setTimeout(resolve, 250); entry.wake = resolve; });
        }
        if (entry.status === 'starting' && !entry.cancelled) {
          await this.stop(id);
          entry.status = 'failed'; entry.error = `Preview did not become ready. ${diagnostic}`; this.changed(id);
        }
      })();
    } catch (error) {
      if (!entry.cancelled) { entry.status = 'failed'; entry.error = error.message; this.changed(id); }
    }
    return this.state(id);
  }
  async prepare(card, number, entry) {
    const pkg = JSON.parse(readFileSync(join(card.path, 'package.json'), 'utf8'));
    prepareDependencies(card.path);
    const bootstrap = fileURLToPath(new URL('./preview-bootstrap.mjs', import.meta.url));
    if (pkg.name === 'devpilot' && existsSync(join(card.path, 'dev-server/server.mjs'))) {
      const data = join(git(card.path, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'devpilot-previews', String(number));
      mkdirSync(data, { recursive: true });
      const database = join(data, 'preview.sqlite');
      if (this.db) await backup(this.db, database);
      if (entry.cancelled) return [];
      const sessionDatabase = this.db?.prepare('PRAGMA database_list').get()?.file;
      const item = this.db?.prepare('select card_number,title from items where id=?').get(card.item_id);
      if (!item) fail(404, 'The preview source card was not found.');
      const context = JSON.stringify({ cardNumber: item.card_number, cardTitle: item.title, mainUrl: this.mainUrl });
      return [process.execPath, bootstrap, card.path, 'devpilot', String(number), this.host, data, database, sessionDatabase || '', context];
    }
    const script = pkg.scripts?.dev ? 'dev' : pkg.scripts?.start ? 'start' : null;
    if (!script) fail(400, 'Preview requires a package.json dev or start script accepting --host and --port.');
    return [process.execPath, bootstrap, card.path, script, String(number), this.host];
  }
  async stop(id) {
    const entry = this.entries.get(id);
    if (!entry) return this.state(id);
    if (entry.stopping) { await entry.stopping; return this.state(id); }
    entry.cancelled = true; entry.status = 'stopping';
    clearTimeout(entry.timer); entry.wake?.();
    entry.stopping = (async () => {
      const child = entry.child;
      if (child?.pid && child.exitCode === null && child.signalCode === null) {
        if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        else { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Already exited. */ } }
      }
      if (child) await entry.exited;
      entry.status = 'stopped'; this.changed(id);
    })();
    await entry.stopping;
    return this.state(id);
  }
  async close() {
    this.closing = true;
    await Promise.all([...this.entries.keys()].map(id => this.stop(id)));
  }
}
