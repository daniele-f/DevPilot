import { connectBoard } from './fixtures/connected-board.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { CardWorktrees, git } from './card-worktrees.mjs';
import { ProjectPlanning } from './project-planning.mjs';
import { startLocalServer } from './server.mjs';
import { Workspace } from './workspace.mjs';

async function setup(t, persistent = false, releaseCiOptions) {
  const directory = await mkdtemp(join(tmpdir(), 'devpilot-release-'));
  const repo = join(directory, 'repository');
  git(directory, 'init', '-b', 'main', repo);
  git(repo, 'config', 'user.name', 'DevPilot Test');
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'commit', '--allow-empty', '-m', 'Base');
  const databasePath = persistent ? join(directory, 'workspace.sqlite') : ':memory:';
  const start = () => startLocalServer({ port: 0, databasePath, releaseCiOptions,
    codexCommand: [process.execPath, fileURLToPath(new URL('./fixtures/codex-app-server.mjs', import.meta.url))] });
  let server = await start();
  t.after(async () => {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  });
  let cookie = '';
  const request = async (path, method = 'GET', value, expected = 200) => {
    const response = await fetch(server.url + '/api' + path, {
      method,
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-DevPilot-Local': '1' },
      body: value === undefined ? undefined : JSON.stringify(value),
    });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  };
  await request('/auth/login', 'POST', { username: 'dev', password: 'dev' });
  const project = await request('/projects', 'POST', { name: 'Planning test' });
  await connectBoard(request, project);
  const projectPath = '/projects/' + project.id;
  await request(projectPath + '/codex', 'PUT', { cwd: repo });
  const item = (title, status, milestone_id) => request(projectPath + '/items', 'POST',
    { title, description: '', type: 'task', priority: 'medium', status, milestone_id });
  const restart = async () => { await server.close(); server = await start(); };
  return { request, projectPath, project, item, repo, databasePath, restart };
}

test('recorded GitHub release CI resumes, stops at failure, and opens one repair at the published commit', async t => {
  let polls = 0, logs = 0, phase = 'waiting';
  const { request, projectPath, project, repo, databasePath, restart } = await setup(t, true, { interval: 25, api: {
    runs: async row => {
      polls++;
      assert.equal(row.repository, 'example/repo');
      return phase === 'waiting' ? [] : [{ id: 473, workflow_id: 1, run_attempt: phase === 'passed' ? 2 : 1,
        head_sha: row.commit_hash, head_branch: row.branch, event: 'push',
        status: phase === 'running' ? 'in_progress' : 'completed',
        conclusion: phase === 'failed' ? 'failure' : phase === 'passed' ? 'success' : null }];
    },
    jobs: async () => [{ id: 144, name: 'verify', conclusion: 'failure', steps: [{ name: 'npm test', conclusion: 'failure' }] }],
    log: async () => { logs++; return 'Failure details for the agent'; },
  } });
  const planning = projectPath + '/planning';
  const record = (token, version, remote) => updateDatabase(databasePath, db =>
    new ProjectPlanning(db, new Workspace(db), {}).record(project.id, {
      token, root: repo, head: git(repo, 'rev-parse', 'main'), confirmed_notes: '', confirmed_at: new Date().toISOString(),
      snapshot: JSON.stringify({ draft: { version, stories: [] }, remote }),
    }));
  assert.equal(record('local-release', '1.0.0', null).ci, null);
  assert.equal(polls, 0);
  git(repo, 'commit', '--allow-empty', '-m', 'GitHub release commit');
  const release = record('github-release', '1.0.1', { github: 'example/repo' });
  assert.equal(release.ci.status, 'waiting');
  await restart();
  const until = async predicate => {
    for (let attempt = 0; attempt < 120; attempt++) {
      const result = await predicate();
      if (result) return result;
      await delay(25);
    }
    assert.fail('Timed out waiting for release CI test state');
  };
  const state = async status => (await request(planning)).releases.find(row => row.id === release.id && row.ci?.status === status);
  phase = 'running';
  await until(() => state('running'));
  await request(planning + '/ci-fix/' + release.id, 'POST', undefined, 409);
  phase = 'failed';
  const failed = await until(() => state('failed'));
  assert.deepEqual(failed.ci.jobs[0].steps, ['npm test']);
  const stopped = polls;
  await delay(100);
  assert.equal(polls, stopped);
  assert.equal(logs, 0);
  assert.equal((await request(projectPath + '/items')).length, 0);

  git(repo, 'commit', '--allow-empty', '-m', 'Local main advanced');
  const newer = git(repo, 'rev-parse', 'main');
  const otherProject = await request('/projects', 'POST', { name: 'Different project' });
  await connectBoard(request, otherProject);
  await request('/projects/' + otherProject.id + '/planning/ci-fix/' + release.id, 'POST', undefined, 404);
  const path = planning + '/ci-fix/' + release.id;
  const [first, second] = await Promise.all([request(path, 'POST'), request(path, 'POST')]);
  assert.equal(first.item_id, second.item_id);
  assert.equal(logs, 1);
  const card = (await request(projectPath + '/items')).find(story => story.id === first.item_id);
  assert.equal(card.type, 'bug');
  assert.match(card.description, /verify \/ npm test/);
  const run = await until(async () => {
    const result = await request('/items/' + first.item_id + '/codex');
    return result?.status === 'review' && result;
  });
  assert.equal(run.worktree.creation_head, release.commit);
  assert.equal(git(repo, 'rev-parse', 'main'), newer);
  const reviewed = (await request(projectPath + '/items')).find(story => story.id === first.item_id);
  assert.equal(reviewed.status, 'testing');
  assert.equal(reviewed.next_actor, 'user');
  assert.ok((await request('/items/' + first.item_id + '/notes')).some(note => note.author === 'codex'));

  phase = 'passed';
  await request(planning + '/ci-recheck/' + release.id, 'POST');
  assert.equal((await until(() => state('passed'))).ci.repair_item_id, first.item_id);
  const completed = polls;
  await delay(100);
  assert.equal(polls, completed);
});

function updateDatabase(path, run) {
  const db = new DatabaseSync(path);
  try { return run(db); } finally { db.close(); }
}

test('GitHub publication requires the current candidate CI result and a refreshed candidate loses old approval', async t => {
  let polls = 0;
  const { request, projectPath, project, repo, databasePath, restart } = await setup(t, true, { interval: 25, api: {
    runs: async row => {
      polls++;
      return [{ id: 502, workflow_id: 1, run_attempt: 1, head_sha: row.commit_hash, head_branch: row.branch,
        path: '.github/workflows/ci.yml', event: 'push', status: 'completed', conclusion: 'success' }];
    },
    jobs: async () => [{ id: 503, name: 'verify', conclusion: 'success' }],
  } });
  const planning = projectPath + '/planning';
  const token = 'first-candidate';
  await mkdir(join(repo, '.github', 'workflows'), { recursive: true });
  await writeFile(join(repo, '.github', 'workflows', 'ci.yml'), 'name: Verify\non: push\n');
  git(repo, 'add', '.github/workflows/ci.yml');
  git(repo, 'commit', '-m', 'Set up the workflow');
  const sha = git(repo, 'rev-parse', 'main');
  git(repo, 'update-ref', 'refs/devpilot/releases/' + token, sha);
  const remote = { github: 'example/repo' };
  const snapshot = JSON.stringify({ draft: { token, version: '1.0.0', ready: true, commit: sha }, remote });
  updateDatabase(databasePath, db => db.prepare(`insert into release_drafts(project_id,token,root,base,head,snapshot)
    values(?,?,?,?,?,?)`).run(project.id, token, repo, sha, sha, snapshot));
  assert.equal((await request(planning)).draft.ci_required, true);
  const blocked = await request(planning + '/publish', 'POST', { token, notes: '' }, 409);
  assert.match(blocked.message, /exact release candidate/);
  assert.equal(git(repo, 'rev-parse', 'main'), sha);
  updateDatabase(databasePath, db => {
    const planning = new ProjectPlanning(db, new Workspace(db), {});
    planning.sendCandidateToCi = (row, destination, branch) => {
      assert.equal(row.head, sha);
      assert.equal(destination.github, remote.github);
      assert.match(branch, /^devpilot-ci\/[a-f0-9-]{36}$/);
      assert.equal(planning.draft(project.id).ci_branch, branch);
    };
    assert.equal(planning.runCandidateCi(project.owner_id ?? 'local-dev', project.id, token).ci.status, 'waiting');
  });
  await restart();
  for (let attempt = 0; attempt < 120 && (await request(planning)).draft.ci?.status !== 'passed'; attempt++) await delay(25);
  assert.ok(polls > 0);
  assert.equal((await request(planning)).draft.ci?.status, 'passed');
  updateDatabase(databasePath, db => {
    const planning = new ProjectPlanning(db, new Workspace(db), {});
    assert.doesNotThrow(() => planning.requireCandidateCi(planning.draft(project.id), remote));
    db.prepare(`update release_drafts set token='second-candidate' where project_id=?`).run(project.id);
  });
  assert.equal((await request(planning)).draft.ci, null);
  assert.match((await request(planning + '/publish', 'POST', { token: 'second-candidate', notes: '' }, 409)).message,
    /exact release candidate/);
});

async function managedStory(fixture, title, status = 'testing') {
  const { item, repo, databasePath } = fixture;
  const story = await item(title, status);
  const tree = new CardWorktrees().create(repo, story.id, story.project_id);
  updateDatabase(databasePath, db => db.prepare(`insert into codex_worktrees
    (item_id,project_id,root,path,branch,target_branch,creation_head) values(?,?,?,?,?,?,?)`)
    .run(story.id, story.project_id, tree.root, tree.path, tree.branch, tree.target_branch, tree.creation_head));
  return { story, tree, path: '/items/' + story.id + '/codex' };
}

async function approve(fixture, path, expected = 200, worktree = null) {
  worktree ??= (await fixture.request(path + '/prepare', 'POST', {})).worktree;
  await fixture.request(path + '/merge', 'POST',
    { approved: true, head: worktree.review_head, base: worktree.review_base }, expected);
  return worktree;
}

test('milestone completion preserves rough stories and links preserve story notes', async t => {
  const { request, projectPath, item } = await setup(t);
  const planning = projectPath + '/planning';
  const milestone = await request(planning + '/milestones', 'POST', { name: 'Faster reviews', goal: 'Save time' });
  const idea = await item('An idea', 'ideas', milestone.id);
  const brainstorm = await item('In discussion', 'brainstorm');
  await request('/items/' + brainstorm.id + '/notes', 'POST', { body: 'Discussion context' });
  await request(projectPath + '/items/' + brainstorm.id, 'PATCH', { milestone_id: milestone.id });
  await request(planning + '/milestones/' + milestone.id, 'PATCH', { complete: true });
  const state = await request(planning);
  assert.ok(state.milestones[0].completed_at);
  assert.deepEqual(state.stories.map(story => [story.id, story.status, story.milestone?.id]),
    [[idea.id, 'ideas', milestone.id], [brainstorm.id, 'brainstorm', milestone.id]]);
  assert.equal((await request('/items/' + brainstorm.id + '/notes'))[0].body, 'Discussion context');
});

test('publishing requires the current project-wide batch and preserves the released acceptance after reopening', async t => {
  const { request, projectPath, item, repo } = await setup(t);
  await writeFile(join(repo, 'package.json'), '{"name":"devpilot","version":"9.0.0"}\n');
  git(repo, 'add', 'package.json');
  git(repo, 'commit', '-m', 'Unrelated npm package with the same name');
  const planning = projectPath + '/planning';
  const milestone = await request(planning + '/milestones', 'POST', { name: 'Reviews', goal: 'Save time' });
  const otherMilestone = await request(planning + '/milestones', 'POST', { name: 'Board', goal: 'Reduce reflow' });
  const first = await item('Accepted', 'done', milestone.id);
  const unfinished = await item('Still working', 'in_progress', milestone.id);
  const projectItems = () => request(projectPath + '/items');
  assert.equal((await projectItems()).find(story => story.id === first.id).published_with_milestone, false);
  const preview = await request(planning + '/preview', 'POST', {});
  assert.equal(preview.ready, true);
  assert.equal(preview.in_progress, 1);
  assert.deepEqual(preview.stories.map(story => story.id), [first.id]);
  const second = await item('Accepted without milestone', 'done');
  const third = await item('Accepted in another milestone', 'done', otherMilestone.id);
  const base = git(repo, 'rev-parse', 'HEAD');
  await request(planning + '/publish', 'POST', { token: preview.token, notes: 'Shipped' }, 409);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), base);
  const refreshed = await request(planning + '/preview', 'POST', {});
  assert.deepEqual(refreshed.stories.map(story => story.id), [first.id, second.id, third.id]);
  git(repo, 'commit', '--allow-empty', '-m', 'Main advanced after review');
  const changedMain = git(repo, 'rev-parse', 'HEAD');
  await request(planning + '/publish', 'POST', { token: refreshed.token, notes: 'Shipped' }, 409);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), changedMain);
  const reviewedMain = await request(planning + '/preview', 'POST', {});
  assert.equal(reviewedMain.version, '0.1.0');
  const release = await request(planning + '/publish', 'POST', { token: reviewedMain.token, notes: 'Shipped' });
  assert.equal(release.version, reviewedMain.version);
  assert.equal(JSON.parse(git(repo, 'show', 'main:package.json')).version, '9.0.0');
  const releasedItems = await projectItems();
  const published = new Map(releasedItems.map(story => [story.id, story.published_with_milestone]));
  assert.equal(published.get(first.id), true);
  assert.equal(published.get(second.id), false);
  assert.equal(published.get(third.id), true);
  assert.equal(published.get(unfinished.id), false);
  const releaseStatus = new Map(releasedItems.map(story => [story.id, story.published]));
  assert.deepEqual([first, second, third, unfinished].map(story => releaseStatus.get(story.id)),
    [true, true, true, false]);
  const editedStandalone = await request(projectPath + '/items/' + second.id, 'PATCH', { title: 'Edited standalone story' });
  assert.equal(editedStandalone.published, true);
  const edited = await request(projectPath + '/items/' + first.id, 'PATCH', { title: 'Edited after publication' });
  assert.equal(edited.published_with_milestone, true);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), release.commit);
  assert.equal(release.branch, 'main');
  assert.match((await request(planning + '/commits/' + release.id)).summary, new RegExp(release.commit));
  await request(projectPath + '/items/' + first.id, 'PATCH', { title: 'Reopened', status: 'todo', milestone_id: null });
  const acceptedAgain = await request(projectPath + '/items/' + first.id, 'PATCH', { status: 'done' });
  assert.equal(acceptedAgain.published_with_milestone, false);
  assert.equal(acceptedAgain.published, false);
  assert.equal((await projectItems()).find(story => story.id === first.id).published_with_milestone, false);
  const state = await request(planning);
  assert.equal(state.releases[0].stories[0].title, 'Accepted');
  assert.equal(state.releases[0].stories[0].milestone.name, 'Reviews');
  assert.equal(state.releases[0].notes, 'Shipped');
  const nextPreview = await request(planning + '/preview', 'POST', {});
  assert.deepEqual(nextPreview.stories.map(story => story.id), [first.id]);
  assert.equal(nextPreview.version, '0.1.1');
});

test('DevPilot publication commits the previewed version to both package files', async t => {
  const { request, projectPath, item, repo } = await setup(t);
  const manifest = { name: 'devpilot', version: '2.4.9' };
  await writeFile(join(repo, 'package.json'), JSON.stringify(manifest));
  await writeFile(join(repo, 'package-lock.json'), JSON.stringify({ ...manifest, packages: {
    '': manifest, 'node_modules/other': { version: '1.0.0' },
  } }));
  await mkdir(join(repo, 'dev-server'));
  await writeFile(join(repo, 'dev-server/project-planning.mjs'), '');
  await mkdir(join(repo, 'scripts'));
  await writeFile(join(repo, 'scripts/verify-production.mjs'), '');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'DevPilot package');

  await item('Ready', 'done');
  const planning = projectPath + '/planning';
  const preview = await request(planning + '/preview', 'POST', {});
  assert.equal(preview.version, '2.4.10');
  assert.equal(JSON.parse(git(repo, 'show', 'main:package.json')).version, '2.4.9');
  for (const version of ['', '2.5', '2.05.0', '2.5.0\n', '2.5.9007199254740992']) {
    await request(planning + '/preview', 'POST', { version }, 400);
  }
  const unchanged = await request(planning + '/preview', 'POST', { version: '2.4.9' });
  assert.equal(unchanged.commit, null);
  assert.match(unchanged.problem, /higher than 2\.4\.9/);
  const selected = await request(planning + '/preview', 'POST', { version: '2.5.0' });
  assert.equal(selected.version, '2.5.0');
  assert.notEqual(selected.commit, preview.commit);
  assert.equal((await request(planning)).draft.requested_version, '2.5.0');
  await request(planning + '/publish', 'POST', { token: preview.token, notes: '' }, 409);
  const release = await request(planning + '/publish', 'POST', { token: selected.token, notes: '' });
  assert.equal(release.version, '2.5.0');
  assert.equal(release.commit, selected.commit);
  assert.equal(JSON.parse(git(repo, 'show', `${release.commit}:package.json`)).version, release.version);
  const lock = JSON.parse(git(repo, 'show', `${release.commit}:package-lock.json`));
  assert.equal(lock.version, release.version);
  assert.equal(lock.packages[''].version, release.version);
  assert.equal(lock.packages['node_modules/other'].version, '1.0.0');
});

test('parallel reviews become stale and conflicts are resolved before acceptance', async t => {
  const { request, projectPath, item, repo } = await setup(t);
  await writeFile(join(repo, 'shared.txt'), 'same base');
  git(repo, 'add', 'shared.txt');
  git(repo, 'commit', '-m', 'Share file');
  const prepare = async title => {
    const story = await item(title, 'todo');
    const path = '/items/' + story.id + '/codex';
    const started = await request(path, 'POST', {});
    for (let i = 0; i < 100; i++) {
      if ((await request(path)).status === 'review') break;
      assert.ok(i < 99, 'The implementation fixture must finish');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    await writeFile(join(started.cwd, 'shared.txt'), title);
    const { worktree } = await request(path + '/prepare', 'POST', {});
    return { story, path, worktree };
  };
  const first = await prepare('First version');
  const second = await prepare('Second version');
  const planning = projectPath + '/planning';
  const approve = ({ path, worktree }, expected = 200) =>
    request(path + '/merge', 'POST', { approved: true, head: worktree.review_head, base: worktree.review_base }, expected);
  await approve(first);
  const ref = 'refs/heads/main';
  assert.equal(git(repo, 'rev-parse', ref), first.worktree.review_head);
  await approve(second, 409);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), first.worktree.review_head);
  await request(second.path + '/prepare', 'POST', {}, 409);
  assert.equal(git(second.worktree.path, 'rev-parse', 'MERGE_HEAD'), first.worktree.review_head);
  await writeFile(join(second.worktree.path, 'shared.txt'), 'Both accepted changes');
  git(second.worktree.path, 'add', 'shared.txt');
  const { worktree } = await request(second.path + '/prepare', 'POST', {});
  assert.equal(worktree.review_base, first.worktree.review_head);
  await approve({ ...second, worktree });
  const retried = await request(planning + '/preview', 'POST', {});
  assert.equal(retried.ready, true, JSON.stringify(retried));
  assert.equal(git(repo, 'rev-parse', retried.candidate_ref), retried.commit);
  assert.equal(git(repo, 'show', retried.commit + ':shared.txt'), 'Both accepted changes');
  const release = await request(planning + '/publish', 'POST', { token: retried.token, notes: 'Both changes' });
  assert.equal(release.commit, retried.commit);
  assert.equal(git(repo, 'rev-parse', ref), release.commit);
  assert.equal(git(repo, 'show', 'main:shared.txt'), 'Both accepted changes');
  assert.deepEqual(release.stories.map(story => story.id), [first.story.id, second.story.id]);

  const empty = await request(planning + '/preview', 'POST', {});
  await request(planning + '/preview/' + empty.token, 'DELETE');
  assert.equal((await request(planning)).draft, null);
});

test('approval leaves origin unchanged and publication pushes the exact reviewed candidate', async t => {
  const fixture = await setup(t, true);
  const { request, projectPath, repo } = fixture;
  const remote = join(dirname(repo), 'origin.git');
  git(repo, 'init', '--bare', '-b', 'main', remote);
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', 'origin', 'main');
  const oldRemote = git(remote, 'rev-parse', 'main');
  const { path, tree } = await managedStory(fixture, 'Reviewed change');
  await writeFile(join(tree.path, 'new.txt'), 'approved');
  const reviewed = await approve(fixture, path);
  assert.equal(git(repo, 'rev-parse', 'main'), reviewed.review_head);
  assert.equal(git(remote, 'rev-parse', 'main'), oldRemote);
  const planning = projectPath + '/planning';
  const preview = await request(planning + '/preview', 'POST', {});
  assert.equal(preview.ready, true, JSON.stringify(preview));
  const { commit } = await request(planning + '/publish', 'POST', { token: preview.token, notes: 'Reviewed release' });
  assert.equal(commit, preview.commit);
  assert.equal(git(remote, 'rev-parse', 'main'), preview.commit);
  assert.equal(git(repo, 'rev-parse', 'main'), preview.commit);
});

test('publication refuses when origin main moves after preview', async t => {
  const { request, projectPath, item, repo } = await setup(t);
  const remote = join(dirname(repo), 'origin.git');
  git(repo, 'init', '--bare', '-b', 'main', remote);
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', 'origin', 'main');
  const local = git(repo, 'rev-parse', 'main');
  await item('Accepted', 'done');
  const planning = projectPath + '/planning';
  const preview = await request(planning + '/preview', 'POST', {});
  assert.equal(preview.ready, true, JSON.stringify(preview));
  const other = join(dirname(repo), 'other');
  git(repo, 'worktree', 'add', '-b', 'other', other, local);
  git(other, 'commit', '--allow-empty', '-m', 'Another publisher');
  git(other, 'push', 'origin', 'HEAD:main');
  const changed = git(remote, 'rev-parse', 'main');
  const error = await request(planning + '/publish', 'POST', { token: preview.token, notes: '' }, 409);
  assert.match(error.message, /origin\/main/i);
  assert.equal(git(remote, 'rev-parse', 'main'), changed);
  assert.equal(git(repo, 'rev-parse', 'main'), local);
  assert.deepEqual((await request(planning)).releases, []);
  const blocked = await request(planning + '/preview', 'POST', {});
  assert.equal(blocked.ready, false);
  assert.match(blocked.problem, /Fetch and merge origin\/main/);
  git(repo, 'fetch', 'origin', 'main');
  git(repo, 'merge', '--ff-only', 'origin/main');
  const refreshed = await request(planning + '/preview', 'POST', {});
  assert.equal(refreshed.ready, true, JSON.stringify(refreshed));
  assert.equal((await request(planning + '/publish', 'POST', { token: refreshed.token, notes: '' })).commit, refreshed.commit);
});

test('a rejected push stays unpublished and can resume from the reviewed local commit', async t => {
  const { request, projectPath, item, repo } = await setup(t);
  const remote = join(dirname(repo), 'origin.git');
  git(repo, 'init', '--bare', '-b', 'main', remote);
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', 'origin', 'main');
  const oldRemote = git(remote, 'rev-parse', 'main');
  await item('Accepted', 'done');
  const planning = projectPath + '/planning';
  const preview = await request(planning + '/preview', 'POST', {});
  const publish = expected => request(planning + '/publish', 'POST', { token: preview.token, notes: '' }, expected);
  git(remote, 'config', 'receive.hideRefs', 'refs/heads/main');
  await publish(409);
  assert.equal(git(remote, 'rev-parse', 'main'), oldRemote);
  assert.equal(git(repo, 'rev-parse', 'main'), preview.commit);
  assert.deepEqual((await request(planning)).releases, []);
  git(remote, 'config', '--unset', 'receive.hideRefs');
  assert.equal((await publish(200)).commit, preview.commit);
  assert.equal(git(remote, 'rev-parse', 'main'), preview.commit);
  assert.equal((await request(planning)).releases.length, 1);
});

async function conflictingBatch(t) {
  const fixture = await setup(t, true);
  const { request, projectPath, repo, databasePath } = fixture;
  await writeFile(join(repo, 'shared.txt'), 'same base');
  git(repo, 'add', 'shared.txt');
  git(repo, 'commit', '-m', 'Share file');
  const base = git(repo, 'rev-parse', 'main');
  const legacy = async (title, file = 'shared.txt') => {
    const { story, tree } = await managedStory(fixture, title, 'done');
    await writeFile(join(tree.path, file), title);
    git(tree.path, 'add', file);
    git(tree.path, 'commit', '-m', title);
    const head = git(tree.path, 'rev-parse', 'HEAD');
    updateDatabase(databasePath, db => db.prepare(
      'update items set accepted_head=?,accepted_base=?,accepted_review_base=?,accepted_root=? where id=?')
      .run(head, base, base, tree.root, story.id));
    return story;
  };
  const first = await legacy('First version');
  const second = await legacy('Second version');
  const later = await legacy('Later changes', 'later.txt');
  const planning = projectPath + '/planning';
  const preview = await request(planning + '/preview', 'POST', {});
  return { request, repo, base, first, second, later, planning, preview };
}

test('release conflict recovery keeps failed and canceled drafts retryable and publishes only on confirmation', async t => {
  const { request, repo, base, first, second, later, planning, preview } = await conflictingBatch(t);
  assert.equal(preview.conflict?.story_id, second.id);
  assert.deepEqual(preview.conflict.files, ['shared.txt']);
  assert.equal(preview.version, null);
  const recovery = planning + '/resolve/' + preview.token;
  const note = body => request('/items/' + second.id + '/notes', 'POST', { body });
  const worktrees = git(repo, 'worktree', 'list', '--porcelain');
  await request(recovery, 'POST', undefined, 409); // Fixture claims success but leaves markers.
  assert.deepEqual((await request(planning)).draft, preview);

  await note('Hold the release recovery turn');
  const pending = request(recovery, 'POST');
  const pendingResult = pending.then(result => ({ result }), error => ({ error }));
  for (let i = 0; ; i++) {
    const candidate = git(repo, 'worktree', 'list', '--porcelain', '-z').split('\0')
      .find(entry => entry.startsWith('worktree ') && entry.endsWith('/batch'))?.slice('worktree '.length);
    if (candidate && existsSync(join(candidate, 'release-recovery-started'))) break;
    assert.ok(i < 100, 'The release recovery turn must start in a candidate worktree');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  await request(planning + '/preview', 'POST', {}, 409);
  await request(recovery, 'DELETE');
  assert.deepEqual((await pendingResult).result, preview);
  assert.equal(git(repo, 'worktree', 'list', '--porcelain'), worktrees);

  await note('Resolve the release conflict now');
  const resolved = await request(recovery, 'POST');
  assert.equal(resolved.ready, true);
  assert.equal(resolved.version, '0.1.0');
  assert.equal(resolved.conflict, null);
  assert.equal(git(repo, 'rev-parse', resolved.candidate_ref), resolved.commit);
  assert.equal(git(repo, 'show', resolved.commit + ':shared.txt'), 'Both accepted changes');
  assert.deepEqual((await request(planning)).draft, resolved);
  assert.equal(git(repo, 'rev-parse', 'main'), base);
  assert.equal(git(repo, 'worktree', 'list', '--porcelain'), worktrees);
  const release = await request(planning + '/publish', 'POST', { token: resolved.token, notes: 'Both changes' });
  assert.equal(release.commit, resolved.commit);
  assert.equal(release.version, resolved.version);
  assert.deepEqual(release.stories.map(story => story.id), [first.id, second.id, later.id]);
  assert.equal(git(repo, 'show', 'main:shared.txt'), 'Both accepted changes');
  assert.equal(git(repo, 'show', 'main:later.txt'), 'Later changes');
});

test('an interrupted publication records the confirmed batch once after main has advanced', async t => {
  const { request, projectPath, item, repo, databasePath } = await setup(t, true);
  const remote = join(dirname(repo), 'origin.git');
  git(repo, 'init', '--bare', '-b', 'main', remote);
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', 'origin', 'main');
  const story = await item('Interrupted release', 'done');
  const planning = projectPath + '/planning';
  const preview = await request(planning + '/preview', 'POST', {});
  updateDatabase(databasePath, db => db.prepare(`insert into project_releases
    (id,project_id,number,branch,commit_hash,root,notes,published_at)
    values ('legacy',?,1,'main',?,?,'Old notes','2026-11-28T21:00:00.000Z')`)
    .run(projectPath.split('/').at(-1), git(repo, 'rev-parse', 'HEAD'), repo));
 updateDatabase(databasePath, db => db.exec(`create trigger fail_release before insert on project_releases
   begin select raise(abort,'interrupted release'); end;`));
 await request(planning + '/publish', 'POST', { token: preview.token, notes: 'Confirmed notes' }, 500);
 assert.equal(git(repo, 'rev-parse', 'main'), preview.commit);
 assert.equal(git(remote, 'rev-parse', 'main'), preview.commit);
 git(repo, 'update-ref', '-d', `refs/devpilot/pushed/${preview.token}`, preview.commit);
 const confirmedAt = updateDatabase(databasePath, db => {
   db.exec('drop trigger fail_release');
   return db.prepare('select confirmed_at from release_drafts where token=?').get(preview.token).confirmed_at;
 });
 git(repo, 'commit', '--allow-empty', '-m', 'Main moved after publication');
 const other = join(dirname(repo), 'other publisher');
 git(repo, 'clone', remote, other);
 git(other, '-c', 'user.name=Other', '-c', 'user.email=other@example.invalid', 'commit', '--allow-empty', '-m', 'Remote main moved');
 git(other, 'push', 'origin', 'main');
  const state = await request(planning);
  assert.equal(state.releases.length, 2);
  const [release, legacy] = state.releases;
  assert.equal(release.number, 2);
  assert.equal(legacy.number, 1);
  assert.equal(legacy.version, null);
  assert.equal(release.version, '0.1.0');
  assert.equal(release.version, preview.version);
  assert.equal(release.commit, preview.commit);
  assert.equal(release.stories[0].id, story.id);
  assert.equal(release.notes, 'Confirmed notes');
  assert.equal(release.published_at, confirmedAt);
  assert.equal(state.draft, null);
  assert.equal((await request(planning + '/publish', 'POST', { token: preview.token, notes: 'Confirmed notes' })).id, release.id);
  assert.equal((await request(planning)).releases.length, 2);
});

test('publication can resume after Git updated only the checkout and preserves additional local work', async t => {
  const fixture = await setup(t, true);
  const { request, projectPath, repo, databasePath } = fixture;
  const { tree, story } = await managedStory(fixture, 'Checkout recovery', 'done');
  await writeFile(join(tree.path, 'new.txt'), 'candidate');
  git(tree.path, 'add', 'new.txt');
  git(tree.path, 'commit', '-m', 'Legacy accepted change');
  const head = git(tree.path, 'rev-parse', 'HEAD');
  git(repo, 'update-ref', 'refs/heads/devpilot/integration/' + story.project_id, head);
  updateDatabase(databasePath, db => db.prepare(
    'update items set accepted_head=?,accepted_base=?,accepted_review_base=?,accepted_root=? where id=?')
    .run(head, tree.creation_head, tree.creation_head, tree.root, story.id));
  const planning = projectPath + '/planning';
  const base = git(repo, 'rev-parse', 'main');
  const notes = 'Confirmed before receiver interrupted';
  const interrupt = candidate => {
    updateDatabase(databasePath, db => db.prepare('update release_drafts set confirmed_notes=?,confirmed_at=? where token=?')
      .run(notes, new Date().toISOString(), candidate.token));
    git(repo, 'read-tree', '-u', '-m', base, candidate.commit);
    assert.equal(git(repo, 'rev-parse', 'main'), base);
    assert.match(git(repo, 'status', '--porcelain'), /^A  new\.txt/);
  };
  interrupt(await request(planning + '/preview', 'POST', {}));
  const preview = await request(planning + '/preview', 'POST', {});
  assert.equal(preview.ready, true, JSON.stringify(preview));
  assert.equal(git(repo, 'status', '--porcelain'), '');
  interrupt(preview);
  await writeFile(join(repo, 'new.txt'), 'local change');
  await request(planning + '/publish', 'POST', { token: preview.token, notes }, 409);
  assert.equal(git(repo, 'rev-parse', 'main'), base);
  assert.equal(git(repo, 'diff', '--name-only'), 'new.txt');
  await writeFile(join(repo, 'new.txt'), 'candidate');
  const release = await request(planning + '/publish', 'POST', { token: preview.token, notes });
  assert.equal(release.commit, preview.commit);
  assert.equal(git(repo, 'status', '--porcelain'), '');
});

test('publication updates the linked main checkout while the configured folder stays on its branch', async t => {
  const { request, projectPath, item, repo } = await setup(t);
  const main = join(dirname(repo), 'main checkout');
  git(repo, 'switch', '-c', 'development');
  git(repo, 'worktree', 'add', main, 'main');
  git(repo, 'commit', '--allow-empty', '-m', 'Development only');
  const development = git(repo, 'rev-parse', 'HEAD');
  await item('Documentation', 'done');
  const planning = projectPath + '/planning';
  const preview = await request(planning + '/preview', 'POST', {});
  const release = await request(planning + '/publish', 'POST', { token: preview.token, notes: 'Documentation' });
  assert.equal(git(repo, 'rev-parse', 'HEAD'), development);
  assert.equal(git(main, 'rev-parse', 'HEAD'), release.commit);
  assert.equal(git(main, 'status', '--porcelain'), '');
});

test('a reopened unpublished story blocks release and deletion until its revert is reviewed and published', async t => {
  const fixture = await setup(t, true);
  const { request, projectPath, repo } = fixture;
  const { story, tree, path } = await managedStory(fixture, 'Unpublished work');
  const planning = projectPath + '/planning', itemPath = projectPath + '/items/' + story.id;
  await writeFile(join(tree.path, 'feature.txt'), 'unpublished');
  const first = await approve(fixture, path);
  const draft = await request(planning + '/preview', 'POST', {});
  await request(itemPath, 'PATCH', { status: 'testing' });
  await request('/items/' + story.id + '/archive', 'PATCH', { archived: true });
  await request('/items/' + story.id, 'DELETE', undefined, 409);
  await request(planning + '/publish', 'POST', { token: draft.token, notes: '' }, 409);
  const blocked = await request(planning + '/preview', 'POST', {});
  assert.equal(blocked.blocker.story_id, story.id);
  assert.equal(blocked.problem, blocked.blocker.message);
  assert.match(blocked.problem, /reopened.*correction or revert/);
  await request('/items/' + story.id + '/archive', 'PATCH', { archived: false });
  git(tree.path, 'revert', '--no-edit', first.review_head);
  const corrected = await approve(fixture, path);
  const preview = await request(planning + '/preview', 'POST', {});
  assert.equal(preview.ready, true, JSON.stringify(preview));
  const release = await request(planning + '/publish', 'POST', { token: preview.token, notes: 'Reviewed revert' });
  assert.equal(release.stories[0].head, corrected.review_head);
  assert.equal(git(repo, 'ls-tree', '-r', '--name-only', 'main'), '');
  const reopened = await request(itemPath, 'PATCH', { status: 'testing' });
  assert.equal(reopened.accepted_head, corrected.review_head);
  assert.equal((await request(planning)).releases[0].stories[0].head, corrected.review_head);
});

test('legacy acceptances migrate through a candidate and their conflict opens in the affected story', async t => {
  const fixture = await setup(t, true);
  const { request, projectPath, repo, databasePath } = fixture;
  await writeFile(join(repo, 'shared.txt'), 'base');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'Base text');
  const base = git(repo, 'rev-parse', 'main');
  const legacy = async title => {
    const managed = await managedStory(fixture, title, 'done');
    await writeFile(join(managed.tree.path, 'shared.txt'), title);
    git(managed.tree.path, 'add', '.');
    git(managed.tree.path, 'commit', '-m', title);
    const head = git(managed.tree.path, 'rev-parse', 'HEAD');
    updateDatabase(databasePath, db => db.prepare('update items set accepted_head=?,accepted_base=?,accepted_review_base=?,accepted_root=? where id=?')
      .run(head, base, base, managed.tree.root, managed.story.id));
    return { ...managed, head };
  };
  const planning = projectPath + '/planning';
  const first = await legacy('Earlier accepted version');
  const cleanMigration = await request(planning + '/preview', 'POST', {});
  assert.equal(cleanMigration.ready, true, JSON.stringify(cleanMigration));
  assert.equal(git(repo, 'show', cleanMigration.commit + ':shared.txt'), 'Earlier accepted version');
  assert.equal(git(repo, 'show', 'main:shared.txt'), 'base');
  const second = await legacy('Conflicting accepted version');
  await request(planning + '/publish', 'POST', { token: cleanMigration.token, notes: '' }, 409);
  const conflicted = await request(planning + '/preview', 'POST', {});
  assert.equal(conflicted.conflict?.story_id, second.story.id, JSON.stringify(conflicted));
  assert.deepEqual(conflicted.conflict.files, ['shared.txt']);
  await request(projectPath + '/items/' + second.story.id, 'PATCH', { status: 'testing' });
  await request(second.path + '/prepare', 'POST', {}, 409);
  assert.equal(git(second.tree.path, 'rev-parse', 'MERGE_HEAD'), first.head);
  await writeFile(join(second.tree.path, 'shared.txt'), 'Both legacy versions');
  git(second.tree.path, 'add', 'shared.txt');
  const reviewed = await approve(fixture, second.path);
  assert.equal(git(repo, 'rev-parse', 'main'), reviewed.review_head);
  const preview = await request(planning + '/preview', 'POST', {});
  assert.equal(preview.ready, true, JSON.stringify(preview));
  assert.deepEqual(preview.stories.map(story => story.id), [first.story.id, second.story.id]);
  await request(planning + '/publish', 'POST', { token: preview.token, notes: 'Migrated' });
  assert.equal(git(repo, 'show', 'main:shared.txt'), 'Both legacy versions');
});

test('legacy integration conflicts are resolved in a reconciliation worktree and the exact candidate ships', async t => {
  const fixture = await setup(t, true);
  const { request, projectPath, repo } = fixture;
  await writeFile(join(repo, 'version.txt'), '1');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'Version 1');
  const { tree, path } = await managedStory(fixture, 'Reviewed version');
  await writeFile(join(tree.path, 'version.txt'), '2');
  const integrated = await approve(fixture, path);
  git(repo, 'update-ref', 'refs/heads/devpilot/integration/' + projectPath.split('/').at(-1), integrated.review_head);
  git(repo, 'reset', '--hard', integrated.review_base);
  const planning = projectPath + '/planning';
  const original = await request(planning + '/preview', 'POST', {});
  await writeFile(join(repo, 'version.txt'), 'main edit');
  git(repo, 'commit', '-am', 'Direct main edit');
  const main = git(repo, 'rev-parse', 'main');
  await request(planning + '/publish', 'POST', { token: original.token, notes: '' }, 409);
  const conflict = await request(planning + '/preview', 'POST', {});
  assert.equal(conflict.ready, false);
  const reconcile = conflict.reconciliation_path;
  assert.ok(reconcile, JSON.stringify(conflict));
  assert.equal(git(reconcile, 'rev-parse', 'HEAD'), integrated.review_head);
  assert.equal(git(reconcile, 'rev-parse', 'MERGE_HEAD'), main);
  await writeFile(join(reconcile, 'version.txt'), '3');
  git(reconcile, 'add', '.');
  git(reconcile, 'commit', '-m', 'Reconcile release version');
  const candidate = await request(planning + '/preview', 'POST', {});
  assert.equal(candidate.ready, true, JSON.stringify(candidate));
  assert.equal(git(repo, 'show', candidate.commit + ':version.txt'), '3');
  await writeFile(join(repo, 'version.txt'), 'local work');
  await request(planning + '/publish', 'POST', { token: candidate.token, notes: '' }, 409);
  assert.equal(git(repo, 'rev-parse', 'main'), main);
  git(repo, 'restore', 'version.txt');
  const published = await request(planning + '/publish', 'POST', { token: candidate.token, notes: '' });
  assert.equal(published.commit, candidate.commit);
  assert.equal(git(repo, 'show', 'main:version.txt'), '3');
});

test('interrupted acceptance records the already-integrated review on retry', async t => {
  const fixture = await setup(t, true);
  const { request, repo, databasePath, projectPath } = fixture;
  const { path, story, tree } = await managedStory(fixture, 'Interrupted review');
  await writeFile(join(tree.path, 'review.txt'), 'reviewed');
  const { worktree } = await request(path + '/prepare', 'POST', {});
  updateDatabase(databasePath, db => db.exec(`create trigger fail_acceptance before update of accepted_head on items
    when new.accepted_head is not null begin select raise(abort,'interrupted acceptance'); end;`));
  await approve(fixture, path, 500, worktree);
  assert.equal(git(repo, 'rev-parse', 'main'), worktree.review_head);
  updateDatabase(databasePath, db => db.exec('drop trigger fail_acceptance'));
  await approve(fixture, path, 200, worktree);
  const draft = await request(projectPath + '/planning/preview', 'POST', {});
  assert.deepEqual(draft.stories.map(story => story.head), [worktree.review_head]);
});

test('forks follow their accepted destination and project forks wait for inherited source edits', async t => {
  const fixture = await setup(t, true);
  const { request, projectPath, repo, item } = fixture;
  const source = await managedStory(fixture, 'Source');
  const fork = async title => {
    const story = await request('/items/' + source.story.id + '/fork', 'POST', { title });
    const path = '/items/' + story.id + '/codex';
    const { worktree } = await request(path);
    return { story, path, worktree };
  };
  await writeFile(join(source.tree.path, 'source.txt'), 'source');
  git(source.tree.path, 'add', '.');
  git(source.tree.path, 'commit', '-m', 'Source work');
  const child = await fork('Source-targeted fork');
  await request(child.path + '/destination', 'POST', { destination: 'source' });
  await writeFile(join(child.worktree.path, 'fork.txt'), 'fork');
  await approve(fixture, child.path);
  const planning = projectPath + '/planning';
  const documentation = await item('Documentation', 'done');
  const preview = await request(planning + '/preview', 'POST', {});
  assert.deepEqual(preview.stories.map(story => story.id), [documentation.id]);

  const projectFork = await fork('Project-targeted fork');
  await request(projectFork.path + '/prepare', 'POST', {}, 409);
  await approve(fixture, source.path);
  await request(planning + '/publish', 'POST', { token: preview.token, notes: '' }, 409);
  await approve(fixture, projectFork.path);

  await writeFile(join(source.tree.path, 'local.txt'), 'unaccepted inherited edits');
  const snapshot = await fork('Fork with dirty source edits');
  const blocked = await request(snapshot.path + '/prepare', 'POST', {}, 409);
  assert.match(JSON.stringify(blocked), /inherited source edits/);
  const refreshed = await request(planning + '/preview', 'POST', {});
  assert.deepEqual(new Set(refreshed.stories.map(story => story.id)), new Set([
    documentation.id, source.story.id, child.story.id, projectFork.story.id,
  ]));
  const release = await request(planning + '/publish', 'POST', { token: refreshed.token, notes: '' });
  assert.equal(git(repo, 'show', release.commit + ':fork.txt'), 'fork');
  assert.equal(git(repo, 'ls-tree', '--name-only', 'main', 'local.txt'), '');
  await request(projectPath + '/items/' + source.story.id, 'PATCH', { status: 'testing' });
  await approve(fixture, source.path);
  await approve(fixture, snapshot.path);
});
