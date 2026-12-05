import assert from 'node:assert/strict';
import { test } from 'node:test';
import { candidateWorkflow, diagnosticExcerpt, inspectReleaseCi } from './release-ci.mjs';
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
