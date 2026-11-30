import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { git } from './card-worktrees.mjs';
import { startLocalServer } from './server.mjs';

async function setup(t, persistent = false) {
  const directory = await mkdtemp(join(tmpdir(), 'devpilot-release-'));
  const repo = join(directory, 'repository');
  git(directory, 'init', '-b', 'main', repo);
  git(repo, 'config', 'user.name', 'DevPilot Test');
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'commit', '--allow-empty', '-m', 'Base');
  const databasePath = persistent ? join(directory, 'workspace.sqlite') : ':memory:';
  const server = await startLocalServer({ port: 0, databasePath,
    codexCommand: [process.execPath, fileURLToPath(new URL('./fixtures/codex-app-server.mjs', import.meta.url))] });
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
  const projectPath = '/projects/' + project.id;
  await request(projectPath + '/codex', 'PUT', { cwd: repo });
  const item = (title, status, milestone_id) => request(projectPath + '/items', 'POST',
    { title, description: '', type: 'task', priority: 'medium', status, milestone_id });
  return { request, projectPath, item, repo, databasePath };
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
  const published = new Map((await projectItems()).map(story => [story.id, story.published_with_milestone]));
  assert.equal(published.get(first.id), true);
  assert.equal(published.get(second.id), false);
  assert.equal(published.get(third.id), true);
  assert.equal(published.get(unfinished.id), false);
  const edited = await request(projectPath + '/items/' + first.id, 'PATCH', { title: 'Edited after publication' });
  assert.equal(edited.published_with_milestone, true);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), release.commit);
  assert.equal(release.branch, 'main');
  assert.match((await request(planning + '/commits/' + release.id)).summary, new RegExp(release.commit));
  await request(projectPath + '/items/' + first.id, 'PATCH', { title: 'Reopened', status: 'todo', milestone_id: null });
  const acceptedAgain = await request(projectPath + '/items/' + first.id, 'PATCH', { status: 'done' });
  assert.equal(acceptedAgain.published_with_milestone, false);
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
  const release = await request(planning + '/publish', 'POST', { token: preview.token, notes: '' });
  assert.equal(release.version, preview.version);
  assert.equal(JSON.parse(git(repo, 'show', `${release.commit}:package.json`)).version, release.version);
  const lock = JSON.parse(git(repo, 'show', `${release.commit}:package-lock.json`));
  assert.equal(lock.version, release.version);
  assert.equal(lock.packages[''].version, release.version);
  assert.equal(lock.packages['node_modules/other'].version, '1.0.0');
});

test('a combined Git conflict identifies the affected story and can be retried after fresh acceptance', async t => {
  const { request, projectPath, item, repo } = await setup(t);
  await writeFile(join(repo, 'shared.txt'), 'same base');
  git(repo, 'add', 'shared.txt');
  git(repo, 'commit', '-m', 'Share file');
  const base = git(repo, 'rev-parse', 'HEAD');
  const accept = async title => {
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
    await request(path + '/merge', 'POST', { approved: true, head: worktree.review_head, base: worktree.review_base });
    return story;
  };
  const first = await accept('First version');
  const second = await accept('Second version');
  const planning = projectPath + '/planning';
  const preview = await request(planning + '/preview', 'POST', {});
  assert.equal(preview.ready, false);
  assert.deepEqual(preview.stories.map(story => story.id), [first.id, second.id]);
  assert.equal(preview.conflict.story_id, second.id);
  assert.deepEqual(preview.conflict.files, ['shared.txt']);
  await request(planning + '/publish', 'POST', { token: preview.token, notes: '' }, 409);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), base);
  assert.deepEqual((await request(planning)).draft.conflict, preview.conflict);

  await request(projectPath + '/items/' + second.id, 'PATCH', { status: 'testing' });
  const cardPath = '/items/' + second.id + '/codex';
  const { worktree: conflictStory } = await request(cardPath);
  assert.throws(() => git(conflictStory.path, 'merge', '--no-edit', preview.conflict.review_ref), /CONFLICT|Git:/);
  await writeFile(join(conflictStory.path, 'shared.txt'), 'Both accepted changes');
  git(conflictStory.path, 'add', 'shared.txt');
  const { worktree } = await request(cardPath + '/prepare', 'POST', {});
  await request(cardPath + '/merge', 'POST', { approved: true, head: worktree.review_head, base: worktree.review_base });
  const retried = await request(planning + '/preview', 'POST', {});
  assert.equal(retried.ready, true, JSON.stringify(retried));
  const release = await request(planning + '/publish', 'POST', { token: retried.token, notes: 'Both changes' });
  assert.equal(git(repo, 'show', 'main:shared.txt'), 'Both accepted changes');
  assert.deepEqual(release.stories.map(story => story.id), [first.id, second.id]);

  const empty = await request(planning + '/preview', 'POST', {});
  await request(planning + '/preview/' + empty.token, 'DELETE');
  assert.equal((await request(planning)).draft, null);
});

test('an interrupted publication records the confirmed batch once after main has advanced', async t => {
  const { request, projectPath, item, repo, databasePath } = await setup(t, true);
  const story = await item('Interrupted release', 'done');
  const planning = projectPath + '/planning';
  const preview = await request(planning + '/preview', 'POST', {});
  const db = new DatabaseSync(databasePath);
  try {
    db.prepare(`insert into project_releases(id,project_id,number,branch,commit_hash,root,notes,published_at)
      values ('legacy',?,1,'main',?,?,'Old notes','2026-11-28T21:00:00.000Z')`)
      .run(projectPath.split('/').at(-1), git(repo, 'rev-parse', 'HEAD'), repo);
    db.prepare('update release_drafts set confirmed_notes=?,confirmed_at=? where token=?')
      .run('Confirmed notes', '2026-11-29T21:00:00.000Z', preview.token);
  } finally { db.close(); }
  git(repo, 'merge', '--ff-only', 'refs/devpilot/releases/' + preview.token);
  const state = await request(planning);
  assert.equal(state.releases.length, 2);
  const [release, legacy] = state.releases;
  assert.equal(release.number, 2);
  assert.equal(legacy.number, 1);
  assert.equal(legacy.version, null);
  assert.equal(release.version, '0.1.0');
  assert.equal(release.version, preview.version);
  assert.equal(release.stories[0].id, story.id);
  assert.equal(release.notes, 'Confirmed notes');
  assert.equal(release.published_at, '2026-11-29T21:00:00.000Z');
  assert.equal(state.draft, null);
  assert.equal((await request(planning + '/publish', 'POST', { token: preview.token, notes: 'Confirmed notes' })).id, release.id);
  assert.equal((await request(planning)).releases.length, 2);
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
