import { execFile } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import { join, win32 } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const options = { encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 4 * 1024 * 1024 };
const codexExecutable = /^codex(?:-(?:(?:x86_64|aarch64)-[a-z0-9-]+|windows-sandbox-service))?(?:\.exe)?$/i;

export function codexProcessStats(previous, current, elapsedMs, logicalCpuCount, physicalBytes = totalmem()) {
  const priorByPid = new Map(previous.map(process => [process.pid, process]));
  const currentByPid = new Map(current.map(process => [process.pid, process]));
  const children = new Map();
  const pending = [];
  for (const process of current) {
    if (codexExecutable.test(win32.basename(process.name))) pending.push(process);
    const parent = currentByPid.get(process.parentPid);
    // A parent PID may have been reused after the original parent exited.
    if (!parent || parent.startedAt > process.startedAt) continue;
    if (!children.has(parent.pid)) children.set(parent.pid, []);
    children.get(parent.pid).push(process);
  }
  let cpuMs = 0;
  let memoryBytes = 0;
  const counted = new Set();
  while (pending.length) {
    const process = pending.pop();
    if (counted.has(process.pid)) continue;
    counted.add(process.pid);
    const prior = priorByPid.get(process.pid);
    if (prior?.startedAt === process.startedAt) cpuMs += Math.max(0, process.cpuMs - prior.cpuMs);
    if (!Number.isFinite(process.memoryBytes)) memoryBytes = null;
    else if (memoryBytes !== null) memoryBytes += process.memoryBytes;
    for (const child of children.get(process.pid) ?? []) pending.push(child);
  }
  const percent = elapsedMs > 0 && logicalCpuCount ? Math.min(100, cpuMs / (elapsedMs * logicalCpuCount) * 100) : null;
  const memoryPercent = memoryBytes !== null && Number.isFinite(physicalBytes) && physicalBytes > 0
    ? memoryBytes / physicalBytes * 100 : null;
  return { percent, memoryBytes, memoryPercent };
}

async function windowsProcesses() {
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await exec(powershell, ['-NoProfile', '-NonInteractive', '-Command', [
    "$ErrorActionPreference = 'Stop'",
    'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,KernelModeTime,UserModeTime,WorkingSetSize,Name | ForEach-Object {',
    '  if ($_.CreationDate) {',
    '    "{0}|{1}|{2}|{3}|{4}|{5}" -f $_.ProcessId,$_.ParentProcessId,$_.CreationDate.ToFileTimeUtc(),($_.KernelModeTime + $_.UserModeTime),$_.WorkingSetSize,$_.Name',
    '  }',
    '}',
  ].join('\n')], options);
  return stdout.trim().split(/\r?\n/).filter(Boolean).map(line => {
    const [pid, parentPid, startedAt, cpu, memory, name] = line.split('|');
    return {
      pid: Number(pid), parentPid: Number(parentPid), startedAt: Number(startedAt),
      cpuMs: Number(cpu) / 10000, memoryBytes: memory ? Number(memory) : null, name,
    };
  });
}

async function unixProcesses() {
  const { stdout } = await exec('ps', ['-axo', 'pid=,ppid=,lstart=,time=,rss=,comm='], {
    ...options, env: { ...process.env, LC_ALL: 'C' },
  });
  return stdout.split('\n').flatMap(line => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\w+\s+\w+\s+\d+\s+\d\d:\d\d:\d\d\s+\d{4})\s+(?:(\d+)-)?([\d:.]+)\s+(\d+|-)\s+(.+)$/);
    if (!match) return [];
    const [, pid, parentPid, start, days = '0', time, rss, name] = match;
    const seconds = time.split(':').reduce((total, part) => total * 60 + Number(part), 0);
    return [{
      pid: Number(pid), parentPid: Number(parentPid), startedAt: Date.parse(start),
      cpuMs: (Number(days) * 86400 + seconds) * 1000, memoryBytes: rss === '-' ? null : Number(rss) * 1024, name,
    }];
  });
}

async function takeSample() {
  const processes = await (process.platform === 'win32' ? windowsProcesses() : unixProcesses());
  if (!processes.some(entry => entry.pid === process.pid)) throw new Error('Process counters are unavailable.');
  return { processes, time: performance.now() };
}

export class CodexCpu {
  previous = null;
  pending = null;
  reading = null;

  read() {
    if (this.pending) return this.pending;
    if (this.reading && performance.now() - this.reading.time < 2500) return this.reading.stats;
    this.pending = this.sample().finally(() => { this.pending = null; });
    return this.pending;
  }

  async sample() {
    try {
      if (!this.previous || performance.now() - this.previous.time > 15_000) {
        this.previous = await takeSample();
        await delay(1500);
      }
      const current = await takeSample();
      const stats = codexProcessStats(this.previous.processes, current.processes, current.time - this.previous.time, cpus().length);
      this.previous = current;
      this.reading = { time: current.time, stats };
      return stats;
    } catch {
      this.previous = null;
      const stats = { percent: null, memoryBytes: null, memoryPercent: null };
      this.reading = { time: performance.now(), stats };
      return stats;
    }
  }
}
