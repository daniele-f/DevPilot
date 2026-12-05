import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CardWorktrees, git } from './card-worktrees.mjs';
import { fail } from './workspace.mjs';

const pending = status => status === 'waiting' || status === 'running';
const failed = conclusion => ['failure', 'timed_out', 'action_required', 'startup_failure'].includes(conclusion);
const terminal = run => run.status === 'completed';
const id = value => Number.isSafeInteger(value) && value > 0;
const label = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 180);
const runUrl = (row, run) => `https://github.com/${row.repository}/actions/runs/${run.id}`;
const pollMs = 10_000;
const discoveryMs = 120_000;
const activeMs = 8 * 60 * 60_000;
export const candidateWorkflow = '.github/workflows/ci.yml';
const exec = promisify(execFile);
let auth;
function githubToken() {
  if (!auth || auth.until <= Date.now()) auth = {
    until: Date.now() + 60_000,
    token: exec('gh', ['auth', 'token', '--hostname', 'github.com'], { timeout: 5000, windowsHide: true })
      .then(({ stdout }) => stdout.trim()).catch(() => ''),
  };
  return auth.token;
}

async function github(repository, path, signal, redirect = 'error') {
  const token = await githubToken();
  const request = credential => fetch(`https://api.github.com/repos/${repository}/actions/${path}`, {
    redirect, signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
      ...(credential ? { Authorization: `Bearer ${credential}` } : {}) },
  });
  let response = await request(token);
  if (token && response.status === 401) {
    await response.body?.cancel();
    response = await request('');
  }
  if (!response.ok) {
    const status = response.status;
    await response.body?.cancel();
    throw Object.assign(new Error('GitHub Actions request failed.'), { status });
  }
  return response;
}

async function pages(repository, path, key, signal) {
  const rows = [];
  for (let page = 1; page <= 10; page++) {
    const data = await (await github(repository, `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`, signal)).json();
    if (!Array.isArray(data[key])) throw new Error('GitHub Actions returned an unexpected response.');
    rows.push(...data[key]);
    if (data[key].length < 100 || data.total_count === rows.length) return rows;
  }
  throw new Error('Too many GitHub Actions results.');
}

export const githubActions = {
  runs: (row, signal) => pages(row.repository, 'runs?' + new URLSearchParams({
    head_sha: row.commit_hash, branch: row.branch, event: 'push',
  }), 'workflow_runs', signal),
  jobs: (row, run, signal) => pages(row.repository, `runs/${run.id}/attempts/${run.run_attempt}/jobs`, 'jobs', signal),
  async log(row, job, signal, summarize = diagnosticExcerpt) {
    // Fetch strips authorization on the cross-origin GitHub log download redirect.
    const response = await github(row.repository, `jobs/${job.id}/logs`, signal, 'follow');
    if (!response.body) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let tail = '', bytes = 0;
    try {
      while (bytes < 4 * 1024 * 1024) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        tail = (tail + decoder.decode(value, { stream: true })).slice(-18_000);
      }
    } finally { await reader.cancel(); }
    return summarize(tail + decoder.decode());
  },
};

export function diagnosticExcerpt(value) {
  const lines = value.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    .replace(/-----BEGIN [^-]+ PRIVATE KEY-----[\s\S]*?(?:-----END [^-]+ PRIVATE KEY-----|$)/gi, '[redacted key]')
    .replace(/\b(?:github_pat_[\w]+|gh[pousr]_[\w]+|sk-[\w-]{12,}|AKIA[A-Z0-9]{16})\b/g, '[redacted token]')
    .split('\n').filter(line => !/\b(?:authorization|token|password|passwd|secret|api[_-]?key)\s*[:=]/i.test(line));
  const errors = lines.flatMap((line, index) => /error|fail(?:ed|ure)|exception/i.test(line) ? [index] : []).slice(-18);
  const include = new Set(lines.slice(-14).map((_, index) => Math.max(0, lines.length - 14) + index));
  for (const index of errors) for (let offset = -2; offset <= 2; offset++) include.add(index + offset);
  return [...include].sort((a, b) => a - b).map(index => lines[index]?.trim().slice(0, 500))
    .filter(Boolean).join('\n').slice(-2600);
}

// Only use file references in diagnostic lines, not arbitrary paths printed by a job.
export function failedFiles(log) {
  const files = new Set();
  for (const line of log.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').split('\n')) {
    const diagnostic = line.replace(/^\d{4}-\d\d-\d\dT\S+\s+/, '').trimStart();
    const match = /^(?:FAIL\s+(?:[\w-]+\s+)?|[\u276f\u00d7]\s+(?:[\w$.<>]+\s+)?|##\[error\]File:\s*)?([\w.@+-]+(?:[\\/][\w.@+-]+)+)(?::\d+|\(\d+,\d+\)|\s+>)/.exec(diagnostic);
    if (!match) continue;
    const path = match[1].replaceAll('\\', '/').replace(/^\.\//, '');
    if (!path.split('/').some(part => part === '.' || part === '..')) files.add(path);
  }
  return [...files];
}

export function matchFailedStories(stories, files, changedFiles) {
  if (!files.length) return { story_ids: [], unmatched: true };
  const owners = new Map(files.map(file => [file, []]));
  for (const story of stories) {
    if (!story.head) continue;
    for (const file of new Set(changedFiles(story))) owners.get(file)?.push(story.id);
  }
  const matches = [...owners.values()];
  return { story_ids: [...new Set(matches.filter(ids => ids.length === 1).flat())],
    unmatched: matches.some(ids => ids.length !== 1) };
}

async function candidateFailureStories(row, result, api, signal) {
  const jobs = result.jobs ?? [];
  const filesByJob = await Promise.all(jobs.slice(0, 3).map(async job => {
    try { return await api.log(row, job, signal, failedFiles); }
    catch { return []; }
  }));
  // Test/alternate adapters may supply log text instead of honoring the summarizer.
  for (const [index, value] of filesByJob.entries())
    if (typeof value === 'string') filesByJob[index] = failedFiles(value);
  const files = [...new Set(filesByJob.flat())];
  try {
    const { draft } = JSON.parse(row.snapshot);
    const worktrees = new CardWorktrees();
    const matches = matchFailedStories(draft.stories, files, story => {
      // The final dependency is the review base, or the accepted base if there is no separate review base.
      const base = story.dependencies?.at(-1);
      if (!base) throw new Error('No review base.');
      return worktrees.comparisonFiles({ cwd: row.root, range: [base, story.head] }, files).map(change => change.path);
    });
    return { ...matches, unmatched: matches.unmatched || filesByJob.some(paths => !paths.length) || jobs.length > 3 };
  } catch {
    return { story_ids: [], unmatched: true };
  }
}

export async function inspectReleaseCi(row, api, signal, now) {
  const age = now - row.started_at;
  const workflows = new Map();
  for (const run of await api.runs(row, signal)) {
    // Ignore PR and unrelated branch results even if returned by GitHub.
    if (!id(run.id) || !id(run.run_attempt) || run.head_sha !== row.commit_hash ||
        run.head_branch !== row.branch || run.event !== 'push' || (row.workflow && run.path !== row.workflow)) continue;
    const key = run.workflow_id ?? run.id;
    const previous = workflows.get(key);
    if (!previous || run.id > previous.id || (run.id === previous.id && run.run_attempt > previous.run_attempt))
      workflows.set(key, run);
  }
  const runs = [...workflows.values()];
  if (!runs.length) return age < discoveryMs ? { status: 'waiting' } : { status: 'missing' };
  const active = runs.filter(run => !terminal(run));
  if (active.length) {
    const url = runUrl(row, active[0]);
    if (age >= activeMs) return { status: 'unavailable', url, detail: 'CI did not finish in time.' };
    return { status: active.every(run => ['queued', 'requested', 'waiting', 'pending'].includes(run.status)) ?
      'waiting' : 'running', url };
  }
  const failures = runs.filter(run => failed(run.conclusion));
  if (failures.length) {
    const jobs = [];
    for (const run of failures.slice(0, 4)) {
      try {
        for (const job of await api.jobs(row, run, signal)) {
          if (!id(job.id) || !failed(job.conclusion)) continue;
          jobs.push({ id: job.id, name: label(job.name), url: `${runUrl(row, run)}/job/${job.id}`,
            steps: (Array.isArray(job.steps) ? job.steps : []).filter(step => failed(step.conclusion))
              .slice(0, 6).map(step => label(step.name)) });
        }
      } catch {
        // The workflow result is authoritative even when job details are unavailable.
      }
    }
    return { status: 'failed', url: runUrl(row, failures[0]), jobs: jobs.slice(0, 12) };
  }
  const incomplete = runs.find(run => run.conclusion !== 'success');
  if (row.workflow && !incomplete) {
    const jobs = await api.jobs(row, runs[0], signal);
    if (!jobs.length || jobs.some(job => job.conclusion !== 'success'))
      return { status: 'unavailable', url: runUrl(row, runs[0]), detail: 'The required CI workflow did not run successfully.' };
  }
  return incomplete
    ? { status: 'unavailable', url: runUrl(row, incomplete), detail: `GitHub concluded: ${label(incomplete.conclusion) || 'unknown'}.` }
    : { status: 'passed', url: runUrl(row, runs[0]) };
}

export class ReleaseCi {
  constructor(db, workspace, codex, { api = githubActions, interval = pollMs, clock = Date.now } = {}) {
    Object.assign(this, { db, workspace, codex, api, interval, clock });
    this.controller = new AbortController();
    this.repairs = new Map();
    this.pendingRows = db.prepare(`select c.release_id as check_id,c.repository,c.status,c.started_at,c.result,r.branch,
      r.commit_hash,null as workflow,null as root,null as snapshot from release_ci c join project_releases r on r.id=c.release_id
      where c.status in ('waiting','running')
      union all select c.token,c.repository,c.status,c.started_at,c.result,c.branch,c.commit_hash,?,d.root,d.snapshot
      from release_candidate_ci c join release_drafts d on d.project_id=c.project_id and d.token=c.token and d.head=c.commit_hash
      where c.status in ('waiting','running') or (c.status='failed' and json_type(c.result,'$.story_failures') is null)
      order by started_at`);
  }

  schedule(delay = 0) {
    if (this.controller.signal.aborted || this.timer || this.active || !this.pendingRows.get(candidateWorkflow)) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.active = this.tick().catch(error => console.error('Release CI watch stopped for this check:', error.message))
        .finally(() => { this.active = null; this.schedule(this.interval); });
    }, delay);
    this.timer.unref();
  }

  async tick() {
    const signal = this.controller.signal;
    const rows = this.pendingRows.all(candidateWorkflow);
    for (let offset = 0; offset < rows.length && !signal.aborted; offset += 4) {
      await Promise.all(rows.slice(offset, offset + 4).map(async row => {
        let next;
        const previous = JSON.parse(row.result);
        try { next = row.status === 'failed' ? { ...previous, status: 'failed' }
          : await inspectReleaseCi(row, this.api, signal, this.clock()); }
        catch (error) {
          const errors = (previous.errors ?? 0) + 1;
          const denied = [401, 403, 404].includes(error.status);
          if (denied || errors >= 5 || this.clock() - row.started_at >= activeMs) {
            next = { status: 'unavailable', url: previous.url, detail: denied
              ? 'GitHub Actions could not be read. Check repository access and sign in with GitHub CLI if needed.'
              : 'Unable to reach GitHub Actions.' };
          } else next = { ...previous, status: row.status, errors };
        }
        if (row.workflow && next.status === 'failed')
          next.story_failures = await candidateFailureStories(row, next, this.api, signal);
        if (signal.aborted) return;
        const { status, ...result } = next;
        const stored = JSON.stringify(result);
        if (row.status !== status || row.result !== stored) {
          if (row.workflow) this.db.prepare(`update release_candidate_ci set status=?,result=?
            where token=? and branch=? and status=?`).run(status, stored, row.check_id, row.branch, row.status);
          else this.db.prepare(`update release_ci set status=?,result=?
            where release_id=? and started_at=? and status in ('waiting','running')`).run(status, stored, row.check_id, row.started_at);
        }
      }));
    }
  }

  lookup(userId, projectId, releaseId) {
    this.workspace.project(projectId, userId);
    const row = this.db.prepare(`select c.*,r.branch,r.commit_hash,r.root,r.version,r.number from release_ci c
      join project_releases r on r.id=c.release_id where r.project_id=? and r.id=?`).get(projectId, releaseId);
    if (!row) fail(404, 'This release is not tracked by GitHub Actions.');
    return row;
  }

  recheck(userId, projectId, releaseId) {
    const row = this.lookup(userId, projectId, releaseId);
    if (this.repairs.has(releaseId)) fail(409, 'Wait for Codex to start before checking this release again.');
    if (!pending(row.status)) this.db.prepare("update release_ci set status='waiting',started_at=?,result='{}' where release_id=?")
      .run(Math.max(this.clock(), row.started_at + 1), releaseId);
    this.schedule();
    return { ok: true };
  }

  async fix(userId, projectId, releaseId) {
    const row = this.lookup(userId, projectId, releaseId);
    if (row.status !== 'failed') fail(409, 'This release does not have a failed CI result.');
    if (this.controller.signal.aborted) fail(409, 'DevPilot is shutting down.');
    const active = this.repairs.get(releaseId);
    if (active) return active;
    const repair = this.startRepair(userId, projectId, row);
    this.repairs.set(releaseId, repair);
    try { return await repair; } finally { this.repairs.delete(releaseId); }
  }

  async startRepair(userId, projectId, row) {
    let itemId = row.repair_item_id;
    if (itemId && this.codex.state(userId, itemId)?.id) return { item_id: itemId };
    const { cwd } = this.codex.config(userId, projectId);
    if (!cwd || await this.codex.folder(cwd) !== row.root)
      fail(409, 'Restore the local project folder used to publish this release before starting Codex.');
    try { git(row.root, 'cat-file', '-e', `${row.commit_hash}^{commit}`); }
    catch { fail(409, 'The release commit is missing from this local repository. Restore it before starting Codex.'); }
    const { url, jobs = [] } = JSON.parse(row.result);
    const release = row.version ?? row.number;
    const failedJobs = jobs.map(job => [job.name, ...job.steps].join(' / ')).join('\n');
    const description = [
      `GitHub Actions failed for release ${release} on ${row.branch} at ${row.commit_hash}.`,
      failedJobs || 'GitHub did not provide failed job details.', url,
    ].filter(Boolean).join('\n\n');
    if (!itemId) {
      itemId = this.workspace.asActor('user', () => {
        const item = this.workspace.saveItem(userId, projectId, { title: `Fix CI for release ${release}`,
          description, type: 'bug', status: 'todo' });
        this.db.prepare('update release_ci set repair_item_id=? where release_id=?').run(item.id, row.release_id);
        return item.id;
      }, userId);
    }
    try {
      const logs = await Promise.all(jobs.slice(0, 3).map(async job => {
        try { return { job: job.name, excerpt: await this.api.log(row, job, this.controller.signal) }; }
        catch { return { job: job.name, excerpt: 'Log unavailable.' }; }
      }));
      if (this.controller.signal.aborted) fail(409, 'DevPilot is shutting down.');
      await this.codex.start(userId, itemId, { mode: 'implementation', message: 'Investigate and fix the release CI failure.' }, {
        root: row.root, commit: row.commit_hash, evidence: { url, jobs, logs },
      });
      return { item_id: itemId };
    } catch (error) {
      this.codex.note(userId, itemId, 'CI repair could not start. ' + error.message);
      throw error;
    }
  }

  async close() {
    this.controller.abort();
    clearTimeout(this.timer);
    await Promise.allSettled([this.active, ...this.repairs.values()]);
  }
}
