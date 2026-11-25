import { CodexRpc } from './codex-rpc.mjs';
import { resolveCodexCommand } from './codex-command.mjs';

function usageWindows(result) {
  const snapshot = result.rateLimitsByLimitId?.codex ?? result.rateLimits;
  const windows = [snapshot?.primary, snapshot?.secondary];
  const readWindow = duration => {
    const window = windows.find(window => window?.windowDurationMins === duration && Number.isFinite(window.usedPercent));
    if (!window) return null;
    return {
      remainingPercent: 100 - Math.max(0, Math.min(100, window.usedPercent)),
      resetsAt: Number.isFinite(window.resetsAt) && window.resetsAt > 0 && window.resetsAt <= 8.64e12 ? window.resetsAt : null,
    };
  };
  return { fiveHour: readWindow(300), weekly: readWindow(7 * 24 * 60) };
}

export class CodexUsage {
  pending = null;
  cached = null;
  rpc = null;
  closing = false;

  constructor(command) {
    this.command = command;
  }

  read() {
    if (this.closing) return null;
    if (this.pending) return this.pending;
    if (this.cached?.expires > Date.now()) return this.cached.value;
    this.pending = this.fetch().then(value => {
      this.cached = { value, expires: Date.now() + (value ? 60_000 : 15_000) };
      return value;
    }).finally(() => { this.pending = null; });
    return this.pending;
  }

  async fetch() {
    let timer;
    try {
      const command = this.command ?? resolveCodexCommand();
      const rpc = this.rpc = new CodexRpc(command, process.cwd(), message => {
        if (message.method && message.id !== undefined) {
          rpc.send({ id: message.id, error: { code: -32601, message: 'Only account usage is available.' } });
        }
      }, () => {});
      timer = setTimeout(() => { void rpc.close(); }, 10_000);
      await rpc.request('initialize', { clientInfo: { name: 'devpilot-stats', title: 'DevPilot statistics', version: '0.1.0' } });
      rpc.send({ method: 'initialized', params: {} });
      const result = await rpc.request('account/rateLimits/read', null);
      return usageWindows(result);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      await this.rpc?.close();
      this.rpc = null;
    }
  }

  async close() {
    this.closing = true;
    await this.rpc?.close();
    await this.pending;
  }
}
