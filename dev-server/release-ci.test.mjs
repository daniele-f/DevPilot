import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { git } from './card-worktrees.mjs';
import { ProjectPlanning } from './project-planning.mjs';
import { ReleaseCi, candidateWorkflow, diagnosticExcerpt, failedFiles, inspectReleaseCi, matchFailedStories } from './release-ci.mjs';
import { githubRepository } from './release-remote.mjs';
import { previewWorkspaceMutation } from './preview-guard.mjs';

const row = { repository: 'owner/repo', branch: 'main', commit_hash: 'test-sha', started_at: 0 };
const signal = new AbortController().signal;
const run = (changes = {}) => ({ id: 8, run_attempt: 1, workflow_id: 18, head_sha: row.commit_hash,
  head_branch: row.branch, event: 'push', status: 'completed', conclusion: 'success', ...changes });
const inspect = (runs, now = 30_000, jobs = async () => []) =>
  inspectReleaseCi(row, { runs: async () => runs, jobs }, signal, now);

test('only GitHub push destinations produce a repository identity', () => {
  for (const remote of ['https://github.com/owner/repo.git', 'git@github.com:owner/repo.git',
    'ssh://git@ssh.github.com:443/owner/repo.git', 'https://name:password@github.com/owner/repo/'])
    assert.equal(githubRepository(remote), 'owner/repo');
  for (const remote of ['https://gitlab.com/owner/repo.git', 'https://github.com.invalid/owner/repo.git',
    'https://github.com/owner/..', 'https://github.com/owner/repo/extra', 'file:///owner/repo'])
    assert.equal(githubRepository(remote), null);
});

test('release discovery ignores other commits, branches and PRs, and eventually stops', async () => {
  const unrelated = [run({ head_sha: 'other' }), run({ head_branch: 'feature' }), run({ event: 'pull_request' })];
  assert.deepEqual(await inspect(unrelated, 0), { status: 'waiting' });
  assert.deepEqual(await inspect(unrelated, 120_000), { status: 'missing' });
  assert.equal((await inspect([run({ status: 'queued' })])).status, 'waiting');
  assert.equal((await inspect([run({ status: 'in_progress' })])).status, 'running');
  assert.equal((await inspect([run({ status: 'in_progress' })], 8 * 60 * 60_000)).status, 'unavailable');
  assert.equal((await inspect([run({ conclusion: 'cancelled' })])).status, 'unavailable');
});

test('completed workflows provide failed jobs and steps, while a later successful attempt wins', async () => {
  const bad = run({ conclusion: 'failure' });
  const result = await inspect([bad, run({ id: 9, workflow_id: 19 })], 30_000, async (_row, selected) => {
    assert.equal(selected, bad);
    return [{ id: 1, name: 'verify', conclusion: 'failure', steps: [
      { name: 'npm ci', conclusion: 'success' }, { name: 'npm test', conclusion: 'failure' },
      { name: 'npm run build', conclusion: 'skipped' },
    ] }, { id: 2, name: 'lint', conclusion: 'success' }];
  });
  assert.deepEqual(result, { status: 'failed', url: 'https://github.com/owner/repo/actions/runs/8',
    jobs: [{ id: 1, name: 'verify', steps: ['npm test'], url: 'https://github.com/owner/repo/actions/runs/8/job/1' }] });
  assert.equal((await inspect([run({ run_attempt: 2 }), bad])).status, 'passed');
  assert.equal((await inspect([run({ id: 9, workflow_id: 19, status: 'in_progress' }), bad])).status, 'running');
  assert.equal((await inspect([bad], 30_000, async () => { throw Error('API error'); })).status, 'failed');
});

test('CI logs redact common credentials and preview routes cannot start or recheck a repair', () => {
  assert.equal(diagnosticExcerpt('TOKEN=hidden\n\x1b[31mError: ghp_example\x1b[0m\nStep failed'),
    'Error: [redacted token]\nStep failed');
  assert.ok(diagnosticExcerpt('failed\n'.repeat(5000)).length <= 2600);
  for (const action of ['ci-fix', 'ci-recheck', 'candidate-ci'])
    assert.equal(previewWorkspaceMutation('POST', '/api/projects/a/planning/' + action + '/b'), true);
});

test('candidate diagnostics flag only stories with a unique matching changed file', () => {
  const files = failedFiles(diagnosticExcerpt([
    '2026-12-05T14:17:58Z \x1b[31mFAIL\x1b[0m devpilot src/app/profile.spec.ts > edits the display name',
    '2026-12-05T14:17:58Z  ❯ src/app/shared.spec.ts:12:8',
    '2026-12-05T14:17:58Z src/app/unknown.ts(1,2): error TS1234',
    '2026-12-05T14:17:58Z sh: src/app/not-a-diagnostic.ts: no such file',
  ].join('\n')));
  assert.deepEqual(files, ['src/app/profile.spec.ts', 'src/app/shared.spec.ts', 'src/app/unknown.ts']);
  const stories = [
    { id: 'profile', head: 'a', files: [files[0], files[1]] },
    { id: 'shared', head: 'b', files: [files[1]] },
    { id: 'unrelated', head: 'c', files: ['src/app/unrelated.ts'] },
    { id: 'no-code', head: null, files },
  ];
  assert.deepEqual(matchFailedStories(stories, files, story => story.files), { story_ids: ['profile'], unmatched: true });
  assert.deepEqual(matchFailedStories(stories, files.slice(0, 1), story => story.files), { story_ids: ['profile'], unmatched: false });
  assert.deepEqual(matchFailedStories(stories, [], story => story.files), { story_ids: [], unmatched: true });
});

test('candidate CI ignores a green unrelated workflow, commit or branch and requires all jobs to pass', async () => {
  const candidate = { ...row, branch: 'devpilot-ci/attempt', workflow: candidateWorkflow };
  const wanted = run({ head_branch: candidate.branch, path: candidateWorkflow });
  const inspectCandidate = (runs, jobs) => inspectReleaseCi(candidate, {
    runs: async () => runs, jobs: async () => jobs,
  }, signal, 30_000);
  const other = [{ ...wanted, path: '.github/workflows/lint.yml' }, { ...wanted, head_branch: 'main' }, { ...wanted, head_sha: 'old' }];
  assert.deepEqual(await inspectCandidate(other, [{ conclusion: 'success' }]), { status: 'waiting' });
  for (const jobs of [[], [{ conclusion: 'skipped' }], [{ conclusion: 'success' }, { conclusion: 'skipped' }]])
    assert.equal((await inspectCandidate([wanted], jobs)).status, 'unavailable');
  assert.equal((await inspectCandidate([wanted, ...other], [{ conclusion: 'success' }])).status, 'passed');
});

test('a stored failed candidate gains story markers without starting another run', async t => {
  const repo = await mkdtemp(join(tmpdir(), 'devpilot-ci-story-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  git(repo, 'init', '-b', 'main');
  git(repo, 'config', 'user.name', 'DevPilot Test');
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'commit', '--allow-empty', '-m', 'Base');
  const base = git(repo, 'rev-parse', 'HEAD');
  await mkdir(join(repo, 'src'));
  await writeFile(join(repo, 'src', 'feature.spec.ts'), 'test');
  git(repo, 'add', '--', 'src');
  git(repo, 'commit', '-m', 'Feature tests');
  const head = git(repo, 'rev-parse', 'HEAD');
  const stories = [{ id: 'needs-fix', head, dependencies: [base] }, { id: 'no-code', head: null }];
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('create table projects(id text primary key,owner_id text); create table card_revisions(project_id text primary key,user_id text,revision integer);');
  db.exec('create table release_drafts(project_id text primary key,token text,root text,head text,snapshot text);');
  db.exec('create table release_ci(release_id text,repository text,status text,started_at integer,result text);');
  db.exec('create table project_releases(id text,branch text,commit_hash text);');
  db.exec(await readFile(new URL('./migrations/044_release_candidate_ci.sql', import.meta.url), 'utf8'));
  db.prepare('insert into release_drafts values(?,?,?,?,?)').run('project', 'failed-draft', repo, head,
    JSON.stringify({ draft: { stories }, remote: { github: 'example/repo' } }));
  db.prepare(`insert into release_candidate_ci(project_id,token,commit_hash,repository,branch,started_at,status,result)
    values(?,?,?,?,?,?,'failed',?)`)
    .run('project', 'failed-draft', head, 'example/repo', 'devpilot-ci/example', 0,
      JSON.stringify({ jobs: [{ id: 504, steps: ['npm test'] }] }));
  let runs = 0, logs = 0;
  const watcher = new ReleaseCi(db, {}, {}, { api: {
    runs: async () => { runs++; return []; },
    log: async (_row, job, _signal, summarize) => {
      assert.equal(job.id, 504);
      logs++;
      return summarize('FAIL devpilot src/feature.spec.ts > renders the feature');
    },
  } });
  const planning = new ProjectPlanning(db, {}, {});
  await watcher.tick();
  const draft = planning.presentDraft(planning.draft('project'));
  assert.equal(draft.ci.status, 'failed');
  assert.deepEqual(draft.ci.story_failures, { story_ids: ['needs-fix'], unmatched: false });
  await watcher.tick();
  assert.equal(runs, 0);
  assert.equal(logs, 1);
});
