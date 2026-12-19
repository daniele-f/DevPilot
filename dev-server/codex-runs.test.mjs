import { seedBoard, connectBoard } from './fixtures/connected-board.mjs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { startLocalServer } from './server.mjs';
import { appendFile, mkdtemp, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Workspace } from './workspace.mjs';
import { CodexRuns } from './codex-runs.mjs';
import { integrationRef } from './project-integration.mjs';

const cwd = await mkdtemp(join(tmpdir(), 'dp-runs-'));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
git('init', '-b', 'main'); git('config', 'core.autocrlf', 'false');
git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
await writeFile(join(cwd, 'baseline.txt'), 'baseline'); git('add', '.'); git('commit', '-m', 'baseline');
after(() => rm(cwd, { recursive: true, force: true }));
const command = [process.execPath, fileURLToPath(new URL('./fixtures/codex-app-server.mjs', import.meta.url))];
test('run overview spans owned projects and excludes archived, superseded or finished brainstorm attention', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(name => name.endsWith('.sql')).sort())
      db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
    for (const id of ['owner', 'other']) db.prepare('insert into users values(?,?,?,?)').run(id, id, 'salt', 'hash');
    const workspace = new Workspace(db);
    const runs = new CodexRuns(db, workspace, command);
    const add = (owner, status, archived = false) => {
      const project = seedBoard(workspace, owner, 'Project');
      const item = workspace.saveItem(owner, project.id, { title: 'Story', description: '', type: 'task', priority: 'medium', status: 'in_progress' });
      if (archived) workspace.archiveItem(owner, item.id, true);
      db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)')
        .run(item.id, item.id, project.id, cwd, status, 'now', 'now');
      return item;
    };
    const active = add('owner', 'running');
    const input = add('owner', 'needs_input');
    add('other', 'waiting');
    add('owner', 'waiting', true);
    const superseded = add('owner', 'needs_input');
    db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)')
      .run('new-run', superseded.id, superseded.project_id, cwd, 'review', 'now', 'now');
    assert.deepEqual(new Set(runs.overview('owner').map(run => run.item.id)), new Set([active.id, input.id]));
    const review = workspace.saveItem('owner', active.project_id, { title: 'Review without run', description: '', type: 'task', priority: 'medium', status: 'testing' });
    const action = workspace.saveItem('owner', active.project_id, { title: 'Action without run', description: '', type: 'task', priority: 'medium', status: 'todo', next_actor: 'user' });
    const preview = add('owner', 'running');
    const failure = add('owner', 'failed');
    runs.previews.entries.set(preview.id, { status: 'running', url: 'http://127.0.0.1:4321' });
    runs.previews.entries.set(superseded.id, { status: 'stopped', url: '' });
    const entries = runs.overview('owner');
    assert.deepEqual(new Set(entries.map(entry => entry.item.id)), new Set([active.id, input.id, review.id, action.id, preview.id, failure.id]));
    assert.equal(entries.find(entry => entry.item.id === preview.id).preview.url, 'http://127.0.0.1:4321');
    assert.equal(entries.find(entry => entry.item.id === review.id).status, null);
    assert.equal(entries.find(entry => entry.item.id === active.id).project_name, 'Project');
    const finished = add('owner', 'needs_input');
    db.prepare("update codex_runs set mode='brainstorm', brainstorm_finished=1 where id=?").run(finished.id);
    const updateFinished = fields => workspace.saveItem('owner', finished.project_id, fields, finished.id);
    updateFinished({ status: 'todo', next_actor: 'user' });
    assert.ok(!runs.overview('owner').some(entry => entry.item.id === finished.id), 'approved To Do handoff does not require input');
    updateFinished({ next_action: 'Confirm the deployment date' });
    assert.equal(runs.overview('owner').find(entry => entry.item.id === finished.id).item.next_action, 'Confirm the deployment date');
    updateFinished({ status: 'done', next_actor: null });
    assert.ok(!runs.overview('owner').some(entry => entry.item.id === finished.id), 'completed story has no stale attention');
    runs.previews.entries.set(finished.id, { status: 'running', url: '' });
    const finishedPreview = runs.overview('owner').find(entry => entry.item.id === finished.id);
    assert.equal(finishedPreview.preview.status, 'running');
    assert.equal(finishedPreview.status, null);
    assert.equal(finishedPreview.brainstorm_finished, true);
    db.prepare("update codex_runs set status='running' where id=?").run(preview.id);
    for (const status of ['starting', 'stopping', 'stopped', 'failed', 'running']) {
      runs.previews.entries.set(preview.id, { status, url: '' });
      assert.equal(runs.overview('owner').some(entry => entry.item.id === preview.id), true,
        `failed run remains visible with ${status} preview`);
    }
    workspace.saveItem('owner', preview.project_id, { ...preview, status: 'done' }, preview.id);
    assert.ok(runs.overview('owner').some(entry => entry.item.id === preview.id), 'running preview remains accessible after completion');
    workspace.archiveItem('owner', preview.id, true);
    assert.ok(!runs.overview('owner').some(entry => entry.item.id === preview.id));
    assert.equal(runs.overview('other').length, 1);
    assert.deepEqual(runs.overview('unknown'), []);
  } finally { db.close(); }
});
async function setup(t, databasePath = ':memory:', codexCommand = command) {
  let server = await startLocalServer({ port: 0, databasePath, codexCommand });
  t.after(() => server.close());
  let cookie = '';
  const request = async (path, method = 'GET', value) => {
    const res = await fetch(server.url + '/api' + path, { method, headers: { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1', Cookie: cookie }, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await request('/auth/login', 'POST', { username: 'dev', password: 'dev' });
  const project = (await request('/projects', 'POST', { name: 'Run project' })).body;
  await connectBoard(request, project);
  const item = async mode => (await request(`/projects/${project.id}/items`, 'POST', { title: 'Run story', description: `MODE:${mode}`, type: 'feature', priority: 'medium', status: 'todo', acceptance_criteria: [{ text: 'Acceptance example', completed: false }] })).body;
  const wait = async (id, predicate) => {
    for (let i = 0; i < 150; i++) {
      const run = (await request(`/items/${id}/codex`)).body;
      if (predicate(run)) return run;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail('Run state did not arrive');
  };
  const restart = async change => {
    await server.close();
    if (change) { const db = new DatabaseSync(databasePath); try { change(db); } finally { db.close(); } }
    server = await startLocalServer({ port: 0, databasePath, codexCommand });
  };
  return { request, project, item, wait, restart };
}

for (const mode of ['--signed-out', '--api-key']) {
  test('ChatGPT sign-in is required before a turn ' + mode, async t => {
    const { request, project, item, wait } = await setup(t, ':memory:', [...command, mode]);
    const path = '/projects/' + project.id + '/codex';
    await request(path, 'PUT', { cwd });
    assert.equal((await request(path + '/models')).status, 409);
    const card = await item('question');
    await request('/items/' + card.id + '/codex', 'POST', { mode: 'brainstorm' });
    const run = await wait(card.id, state => state?.status === 'failed');
    assert.match(run.summary, /sign in with ChatGPT/);
    assert.ok(!run.thread_id);
  });
}

test('a legacy direct run moves to an isolated worktree and resumes there after a restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-direct-'));
  const { request, project, item, wait, restart } = await setup(t, join(directory, 'workspace.sqlite'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const story = await item('modelselection');
  const path = `/items/${story.id}/codex`;
  const configured = await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  assert.equal(configured.status, 200);

  await restart(db => {
    db.prepare(`insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at,mode,workspace_mode,thread_id)
      values(?,?,?,?,?,?,?,?,?,?)`).run('legacy-direct', story.id, project.id, configured.body.cwd, 'review',
      '2026-01-01', '2026-01-01', 'implementation', 'direct', 'legacy-direct-thread');
  });

  const started = await request(path, 'POST', { message: 'Continue implementation.' });
  assert.equal(started.status, 200);
  assert.ok(started.body.worktree);
  assert.equal(started.body.cwd, started.body.worktree.path);
  assert.notEqual(started.body.cwd, configured.body.cwd);
  const reviewed = await wait(story.id, run => run?.status === 'review');
  assert.ok(reviewed.thread_id);
  assert.match(reviewed.summary, /^start:/);
  const card = (await request(`/projects/${project.id}/items`)).body.find(row => row.id === story.id);
  assert.equal(card.status, 'testing');
  assert.equal(card.next_actor, 'user');

  await restart();
  const continued = await request(path, 'POST', { message: 'Follow up.' });
  assert.equal(continued.status, 200);
  assert.equal(continued.body.worktree.path, started.body.worktree.path);
  const result = await wait(story.id, run => run?.status === 'review');
  assert.equal(result.cwd, started.body.cwd);
  assert.equal(result.thread_id, reviewed.thread_id);
  assert.match(result.summary, /^resume:/);
});

test('legacy launch payloads still give concurrent implementations separate worktrees', async t => {
  const { request, project, item, wait } = await setup(t);
  assert.equal((await request(`/projects/${project.id}/codex`, 'PUT', { cwd })).status, 200);
  const first = await item('question');
  const second = await item('modelselection');
  const path = id => `/items/${id}/codex`;
  const started = await request(path(first.id), 'POST', { workspace_mode: 'direct' });
  assert.equal(started.status, 200);
  assert.equal(started.body.cwd, started.body.worktree?.path);
  await wait(first.id, run => run?.status === 'waiting');
  const isolated = await request(path(second.id), 'POST', { workspace_mode: 'direct' });
  assert.equal(isolated.status, 200);
  assert.equal(isolated.body.cwd, isolated.body.worktree?.path);
  assert.notEqual(isolated.body.cwd, started.body.cwd);
  await wait(second.id, run => run?.status === 'review');
});

test('Codex model preferences persist and apply on implementation and brainstorm follow-ups', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-models-'));
  const { request, project, item, wait, restart } = await setup(t, join(directory, 'workspace.sqlite'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const projectPath = `/projects/${project.id}/codex`;
  const other = (await request('/projects', 'POST', { name: 'Other project' })).body;
  await connectBoard(request, other);
  const story = await item('modelselection');
  const storyPath = `/items/${story.id}/codex`;
  assert.deepEqual(await request(projectPath + '/model'), { status: 200, body: { model: null } });
  assert.equal((await request(projectPath + '/model', 'PUT', { model: 42 })).status, 400);
  assert.equal((await request('/items/missing/codex/model', 'PUT', { model: 'fixture-project' })).status, 404);
  assert.equal((await request(projectPath, 'PUT', { cwd })).status, 200);
  assert.deepEqual((await request(`/projects/${project.id}/codex-model-options`)).body, [
    { id: 'fixture-default', label: 'Default model' },
    { id: 'fixture-project', label: 'Project model' },
    { id: 'fixture-override', label: 'Override model' },
  ]);
  assert.equal((await request(projectPath + '/model', 'PUT', { model: 'fixture-project' })).status, 200);
  assert.equal((await request(storyPath + '/model', 'PUT', { model: 'fixture-override' })).status, 200);
  await restart();
  assert.deepEqual((await request(projectPath + '/model')).body, { model: 'fixture-project' });
  assert.deepEqual((await request(storyPath + '/model')).body, { model: 'fixture-override' });
  assert.deepEqual((await request(`/projects/${other.id}/codex/model`)).body, { model: null });

  const run = async (mode, method, model) => {
    assert.equal((await request(storyPath, 'POST', { mode, ...(method === 'resume' ? { message: 'Follow up.' } : {}) })).status, 200);
    const result = await wait(story.id, r => ['review', 'needs_input', 'failed'].includes(r?.status));
    assert.equal(result.summary, `${method}: ${model} / ${model}`);
  };
  await run('implementation', 'start', 'fixture-override');
  await request(storyPath + '/model', 'PUT', { model: null });
  await run('implementation', 'resume', 'fixture-project');
  await run('brainstorm', 'start', 'fixture-project');
  await request(storyPath + '/model', 'PUT', { model: 'fixture-override' });
  await run('brainstorm', 'resume', 'fixture-override');
  await request(projectPath + '/model', 'PUT', { model: null });
  await request(storyPath + '/model', 'PUT', { model: null });
  await run('brainstorm', 'resume', 'fixture-default');
});

test('ticket creation saves an optional Codex model for the first run', async t => {
  const { request, project, wait } = await setup(t);
  const projectPath = `/projects/${project.id}`;
  const items = projectPath + '/items';
  const draft = { title: 'New ticket', description: 'MODE:modelselection', type: 'feature', priority: 'medium', status: 'todo' };
  assert.equal((await request(projectPath + '/codex', 'PUT', { cwd })).status, 200);
  assert.equal((await request(projectPath + '/codex/model', 'PUT', { model: 'fixture-project' })).status, 200);
  assert.equal((await request(items, 'POST', { ...draft, codex_model: 42 })).status, 400);
  assert.deepEqual((await request(items)).body, []);

  for (const [selection, effective] of [['fixture-override', 'fixture-override'], [null, 'fixture-project']]) {
    const created = await request(items, 'POST', { ...draft, codex_model: selection });
    assert.equal(created.status, 200);
    const storyId = created.body.id;
    const storyPath = `/items/${storyId}/codex`;
    assert.deepEqual((await request(storyPath + '/model')).body, { model: selection });
    assert.equal((await request(storyPath, 'POST', { mode: 'implementation' })).status, 200);
    const run = await wait(storyId, value => ['review', 'failed'].includes(value?.status));
    assert.equal(run.summary, `start: ${effective} / ${effective}`);
  }
  assert.deepEqual((await request(projectPath + '/codex/model')).body, { model: 'fixture-project' });
});

test('context links are unique, same-project, shared, and leave story workflow independent', async t => {
  const { request, project, item } = await setup(t);
  const firstDraft = await item('first');
  const second = await item('second');
  const backgroundDraft = await item('background');
  const updateStory = async (story, fields) =>
    (await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', fields)).body;
  const first = await updateStory(firstDraft, { status: 'in_progress', next_actor: 'codex' });
  const background = await updateStory(backgroundDraft, { status: 'testing', next_actor: 'user' });
  const otherProject = (await request('/projects', 'POST', { name: 'Other project' })).body;
  await connectBoard(request, otherProject);
  const otherStory = (await request(`/projects/${otherProject.id}/items`, 'POST', {
    title: 'Elsewhere', description: '', type: 'feature', priority: 'medium', status: 'todo',
  })).body;
  const link = (source, target, method = 'PUT') => request(`/items/${source.id}/context-stories/${target.id}`, method);
  const stories = async () => (await request(`/projects/${project.id}/items`)).body;

  assert.equal((await link(first, background)).status, 200);
  assert.equal((await link(first, background)).status, 200);
  assert.equal((await link(second, background)).status, 200);
  assert.equal((await link(first, first)).status, 400);
  assert.equal((await link(first, otherStory)).status, 404);
  assert.equal((await link(otherStory, first)).status, 404);
  let items = await stories();
  assert.deepEqual(items.find(story => story.id === first.id).context_story_ids, [background.id]);
  assert.deepEqual(items.find(story => story.id === second.id).context_story_ids, [background.id]);
  for (const original of [first, second, background]) {
    const current = items.find(story => story.id === original.id);
    assert.equal(current.status, original.status);
    assert.equal(current.next_actor, original.next_actor);
    assert.equal(current.updated_at, original.updated_at);
  }

  assert.equal((await link(first, background, 'DELETE')).status, 200);
  assert.deepEqual((await stories()).find(story => story.id === first.id).context_story_ids, []);
  await request(`/items/${background.id}/archive`, 'PATCH', { archived: true });
  assert.deepEqual((await stories()).find(story => story.id === second.id).context_story_ids, [background.id]);
  await request(`/items/${background.id}`, 'DELETE');
  assert.deepEqual((await stories()).find(story => story.id === second.id).context_story_ids, []);
});

test('story creation saves context links atomically and deduplicates selections', async t => {
  const { request, project, item } = await setup(t);
  const first = await item('first');
  const second = await item('second');
  const otherProject = (await request('/projects', 'POST', { name: 'Other project' })).body;
  await connectBoard(request, otherProject);
  const draft = { title: 'New story', description: '', type: 'task', priority: 'medium', status: 'todo' };
  const other = (await request(`/projects/${otherProject.id}/items`, 'POST', draft)).body;
  const path = `/projects/${project.id}/items`;
  const create = context_story_ids => request(path, 'POST', { ...draft, context_story_ids });
  for (const [ids, status] of [[first.id, 400], [[42], 400], [[first.id, 'missing'], 404], [[first.id, other.id], 404]]) {
    assert.equal((await create(ids)).status, status);
    assert.deepEqual((await request(path)).body.map(story => story.id).sort(), [first.id, second.id].sort());
  }
  const created = await create([first.id, second.id, first.id]);
  assert.equal(created.status, 200);
  assert.deepEqual(created.body.context_story_ids, [first.id, second.id].sort());
  assert.deepEqual((await request(path)).body.find(story => story.id === created.body.id).context_story_ids,
    created.body.context_story_ids);
});

test('each Codex turn receives fresh direct context story fields, including after removal', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const background = await item('background');
  const nested = await item('nested');
  const active = (await request(`/projects/${project.id}/items`, 'POST', {
    title: 'Run story', description: 'MODE:linkedcontext', type: 'feature', priority: 'medium', status: 'todo',
    context_story_ids: [background.id],
  })).body;
  const activeLink = `/items/${active.id}/context-stories/${background.id}`;
  await request(`/items/${background.id}/context-stories/${nested.id}`, 'PUT');
  await request(`/items/${background.id}/notes`, 'POST', { body: 'Private background note' });
  const start = async message => {
    assert.equal((await request(`/items/${active.id}/codex`, 'POST', { message })).status, 200);
    const run = await wait(active.id, r => ['review', 'failed'].includes(r?.status));
    assert.equal(run.status, 'review', run.summary);
    return JSON.parse(run.summary);
  };
  assert.deepEqual(await start('Read the linked context.'), [{
    card_number: background.card_number, title: 'Run story', status: 'todo', description: 'MODE:background',
    acceptance_criteria: [{ text: 'Acceptance example', completed: false }],
  }]);

  await request(`/projects/${project.id}/items/${background.id}`, 'PATCH', {
    title: 'Updated background', status: 'testing', description: 'Latest details',
    acceptance_criteria: [{ text: 'Updated check', completed: false }],
  });
  assert.deepEqual(await start('resume-check'), [{
    card_number: background.card_number, title: 'Updated background', status: 'testing', description: 'Latest details',
    acceptance_criteria: [{ text: 'Updated check', completed: false }],
  }]);
  await request(activeLink, 'DELETE');
  assert.deepEqual(await start('resume-check'), []);
});

test('automatic text settings validate, persist across restarts and isolate projects', async t => {
  const storage = await mkdtemp(join(tmpdir(), 'dp-text-settings-'));
  const { request, project, restart } = await setup(t, join(storage, 'settings.sqlite'));
  t.after(() => rm(storage, { recursive: true, force: true }));
  const path = `/projects/${project.id}/codex/text-settings`;
  assert.deepEqual((await request(path)).body, { automatic_rewriting: false });
  for (const automatic_rewriting of ['false', 0, null])
    assert.equal((await request(path, 'PUT', { automatic_rewriting })).status, 400);
  assert.deepEqual((await request(path, 'PUT', { automatic_rewriting: false })).body, { automatic_rewriting: false });
  const other = (await request('/projects', 'POST', { name: 'Other project' })).body;
  await connectBoard(request, other);
  assert.deepEqual((await request(`/projects/${other.id}/codex/text-settings`)).body, { automatic_rewriting: false });
  assert.equal((await request('/projects/missing/codex/text-settings', 'PUT', { automatic_rewriting: false })).status, 404);
  await restart();
  assert.deepEqual((await request(path)).body, { automatic_rewriting: false });
  assert.deepEqual((await request(path, 'PUT', { automatic_rewriting: true })).body, { automatic_rewriting: true });
  await restart();
  assert.deepEqual((await request(path)).body, { automatic_rewriting: true });
  assert.deepEqual((await request(path, 'PUT', { automatic_rewriting: false, require_approval: true })).body, { automatic_rewriting: false });
  await restart(db => db.prepare("insert into users select 'text-other','text-other',salt,password_hash from users where username='dev'").run());
  assert.equal((await request('/auth/login', 'POST', { username: 'text-other', password: 'dev' })).status, 200);
  assert.equal((await request(path)).status, 404);
  assert.equal((await request(path, 'PUT', { automatic_rewriting: false })).status, 404);
});

test('retired card text review API cannot read or apply old proposals', async t => {
  const { request, item } = await setup(t);
  const story = await item('review');
  const path = `/items/${story.id}/codex/card-rewrite`;
  assert.equal((await request(path)).status, 404);
  assert.equal((await request(path, 'POST', { id: 'legacy', decision: 'approve' })).status, 404);
});

test('tool permissions default off, persist, enforce project precedence and isolate projects', async t => {
  const storage = await mkdtemp(join(tmpdir(), 'dp-tool-permissions-'));
  const { request, project, item, restart } = await setup(t, join(storage, 'permissions.sqlite'));
  t.after(() => rm(storage, { recursive: true, force: true }));
  const story = await item('approval');
  const cardPath = `/items/${story.id}/codex/permissions`;
  const projectPath = `/projects/${project.id}/codex/permissions`;
  const off = { auto_approve: false, project_auto_approve: false, effective_auto_approve: false };
  assert.deepEqual((await request(cardPath)).body, off);
  assert.deepEqual((await request(projectPath)).body, { auto_approve: false });
  for (const auto_approve of ['true', 1, null]) {
    assert.equal((await request(cardPath, 'PUT', { auto_approve })).status, 400);
    assert.equal((await request(projectPath, 'PUT', { auto_approve })).status, 400);
  }
  assert.equal((await request(cardPath, 'PUT', { auto_approve: true })).body.effective_auto_approve, true);
  await request(projectPath, 'PUT', { auto_approve: true });
  assert.deepEqual((await request(cardPath)).body, { auto_approve: true, project_auto_approve: true, effective_auto_approve: true });
  assert.equal((await request(cardPath, 'PUT', { auto_approve: false })).status, 409);
  const future = await item('approval');
  assert.deepEqual((await request(`/items/${future.id}/codex/permissions`)).body,
    { auto_approve: false, project_auto_approve: true, effective_auto_approve: true });
  const other = (await request('/projects', 'POST', { name: 'Separate project' })).body;
  await connectBoard(request, other);
  assert.deepEqual((await request(`/projects/${other.id}/codex/permissions`)).body, { auto_approve: false });
  await restart();
  assert.equal((await request(projectPath)).body.auto_approve, true);
  assert.equal((await request(cardPath)).body.auto_approve, true);
  await request(projectPath, 'PUT', { auto_approve: false });
  assert.equal((await request(cardPath)).body.effective_auto_approve, true);
  assert.deepEqual((await request(`/items/${future.id}/codex/permissions`)).body, off);
  await request(cardPath, 'PUT', { auto_approve: false });
  await restart();
  assert.deepEqual((await request(cardPath)).body, off);
  await restart(db => db.prepare("insert into users select 'permission-other','permission-other',salt,password_hash from users where username='dev'").run());
  assert.equal((await request('/auth/login', 'POST', { username: 'permission-other', password: 'dev' })).status, 200);
  for (const path of [cardPath, projectPath]) {
    assert.equal((await request(path)).status, 404);
    assert.equal((await request(path, 'PUT', { auto_approve: true })).status, 404);
  }
});

test('card and project switches approve current and future tool requests but keep questions waiting', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const card = await item('approval');
  await request(`/items/${card.id}/codex`, 'POST');
  await wait(card.id, r => r?.pending.length === 1);
  assert.equal((await request(`/items/${card.id}/codex/permissions`, 'PUT', { auto_approve: true })).status, 200);
  await wait(card.id, r => r?.status === 'review');
  const notes = (await request(`/items/${card.id}/notes`)).body;
  assert.ok(notes.some(note => /automatically approved.*card/i.test(note.body)));
  // Subsequent runs use the saved card setting.
  await request(`/items/${card.id}/codex`, 'POST');
  await wait(card.id, r => r?.status === 'review');
  const file = await item('autofile');
  await request(`/items/${file.id}/codex`, 'POST');
  await wait(file.id, r => r?.pending.length === 1);
  await request(`/projects/${project.id}/codex/permissions`, 'PUT', { auto_approve: true });
  await wait(file.id, r => r?.status === 'review');
  const future = await item('approval');
  await request(`/items/${future.id}/codex`, 'POST');
  await wait(future.id, r => r?.status === 'review');
  const question = await item('question');
  await request(`/items/${question.id}/codex`, 'POST');
  const waiting = await wait(question.id, r => r?.pending.length === 1);
  assert.equal(waiting.pending[0].kind, 'question');
  await request(`/projects/${project.id}/codex/permissions`, 'PUT', { auto_approve: true });
  assert.equal((await request(`/items/${question.id}/codex`)).body.pending[0].kind, 'question');
  await request(`/items/${question.id}/codex/reply`, 'POST', { request_id: waiting.pending[0].id, answers: { color: 'Blue' } });
  await wait(question.id, r => r?.status === 'review');
  await request(`/projects/${project.id}/codex/permissions`, 'PUT', { auto_approve: false });
  const manual = await item('approval');
  await request(`/items/${manual.id}/codex`, 'POST');
  await wait(manual.id, r => r?.pending.length === 1);
});

test('auto-approval only grants supported tool decisions and does not create remembered grants', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(name => name.endsWith('.sql')).sort())
      db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
    db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
    const workspace = new Workspace(db);
    const runs = new CodexRuns(db, workspace, command);
    const project = seedBoard(workspace, 'owner', 'Automatic grants');
    runs.projectPermissions('owner', project.id, { auto_approve: true });
    const cases = [
      { method: 'item/commandExecution/requestApproval', params: { command: 'command', networkApprovalContext: { host: 'example.com' } }, auto: true },
      { method: 'item/fileChange/requestApproval', params: { grantRoot: cwd, availableDecisions: ['accept', 'decline'] }, auto: true },
      { method: 'item/commandExecution/requestApproval', params: { command: 'brainstorm command' }, auto: true, brainstorm: true },
      { method: 'item/commandExecution/requestApproval', params: { availableDecisions: ['decline'] } },
      { method: 'item/commandExecution/requestApproval', params: { availableDecisions: 'accept' } },
      { method: 'item/tool/requestUserInput', params: { questions: [{ id: 'answer', question: 'Choose?', options: [] }] } },
      { method: 'item/tool/requestUserInput', params: { questions: [{ isSecret: true }] }, unsupported: true },
      { method: 'future/permission/requestApproval', params: {}, unsupported: true },
    ];
    for (const [index, example] of cases.entries()) {
      const story = workspace.saveItem('owner', project.id, { title: `Case ${index}`, description: '', type: 'task', priority: 'medium', status: 'in_progress' });
      const messages = [];
      const run = { id: story.id, userId: 'owner', itemId: story.id, projectId: project.id, pending: [], items: new Map(), rpc: { send: value => messages.push(value) } };
      db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)')
        .run(run.id, story.id, project.id, cwd, 'running', 'now', 'now');
      if (example.brainstorm) {
        runs.createBrainstorm('owner', story.id);
        runs.update(run.id, { mode: 'brainstorm' });
      }
      runs.event(run, { id: 1, method: example.method, params: example.params });
      if (example.auto) {
        assert.deepEqual(messages, [{ id: 1, result: { decision: 'accept' } }]);
        assert.equal(run.pending.length, 0);
        assert.match(workspace.notes('owner', story.id).at(-1).body, /automatically approved using the project setting/);
      } else if (example.unsupported) {
        assert.equal(messages[0].error.code, -32601);
        assert.equal(run.pending.length, 0);
      } else {
        assert.deepEqual(messages, []);
        assert.equal(run.pending.length, 1);
      }
    }
    assert.equal(db.prepare('select count(*) as count from codex_command_approvals').get().count, 0);
  } finally { db.close(); }
});

test('idea starts and follow-ups stay in Brainstorm until the user promotes to To Do', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('brainstorm');
  const path = `/projects/${project.id}/items/${story.id}`;
  await request(path, 'PATCH', { status: 'ideas' });
  const saved = async () => (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
  for (const message of ['', 'Continue clarifying']) {
    assert.equal((await request(`/items/${story.id}/codex`, 'POST', message ? { message } : {})).status, 200);
    const run = await wait(story.id, r => ['needs_input', 'review', 'failed'].includes(r?.status));
    assert.equal(run.status, 'needs_input');
    assert.equal((await saved()).status, 'brainstorm');
    assert.equal((await saved()).next_actor, 'user');
  }
  assert.equal((await request(path, 'PATCH', { status: 'todo', description: 'MODE:implementation' })).status, 200);
  await request(`/items/${story.id}/codex`, 'POST');
  assert.equal((await wait(story.id, r => ['review', 'failed'].includes(r?.status))).status, 'review');
  assert.equal((await saved()).status, 'testing');
});

test('Codex requests brainstorming without moving the card; explicit approval survives restart and preserves context', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-propose-brainstorm-'));
  const { request, project, item, wait, restart } = await setup(t, join(directory, 'state.sqlite'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('requestbrainstorm');
  const base = `/items/${story.id}`;
  const saved = async () => (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
  await request(`${base}/codex`, 'POST');
  const proposed = await wait(story.id, r => r?.status === 'needs_input');
  assert.equal(proposed.attention.proposal_action, 'start_brainstorm');
  assert.equal((await saved()).status, 'in_progress');
  assert.deepEqual((await request(`${base}/brainstorms`)).body, []);
  await request(`${base}/codex`, 'POST', { message: 'Explain the alternatives first.' });
  const replied = await wait(story.id, r => r?.status === 'needs_input');
  assert.equal(replied.mode, 'implementation');
  assert.equal((await saved()).status, 'in_progress');
  assert.deepEqual((await request(`${base}/brainstorms`)).body, []);
  await restart();
  assert.equal((await request(`${base}/codex`)).body.attention.proposal_action, 'start_brainstorm');
  const started = await request(`${base}/codex`, 'POST', { action: 'approve_proposal', message: 'Keep the existing API.' });
  assert.equal(started.status, 200);
  assert.equal(started.body.mode, 'brainstorm');
  assert.equal((await saved()).status, 'brainstorm');
  const discussion = await wait(story.id, r => ['needs_input', 'failed'].includes(r?.status));
  assert.equal(discussion.status, 'needs_input', discussion.summary);
  assert.equal(discussion.attention.kind, 'question');
  const threads = (await request(`${base}/brainstorms`)).body;
  assert.equal(threads.length, 1);
  const transcript = (await request(`${base}/brainstorms/${threads[0].id}`)).body;
  assert.ok(transcript.messages.some(m => m.author === 'user' && m.body.includes('Keep the existing API.')));
  assert.equal((await request(`${base}/codex`, 'POST', { action: 'approve_proposal' })).status, 409);
});

test('brainstorm proposal actions fail closed when unknown, misplaced or already brainstorming', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const [kind, action, mode] of [['proposal', 'unknown', 'implementation'], ['question', 'start_brainstorm', 'implementation'], ['proposal', 'start_brainstorm', 'brainstorm']]) {
    const story = await item('proposalmetadata');
    await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { description: `MODE:proposalmetadata KIND:${kind} ACTION:${action}` });
    await request(`/items/${story.id}/codex`, 'POST', { mode });
    const proposed = await wait(story.id, r => r?.status === 'needs_input');
    assert.equal(proposed.attention, null);
    assert.equal((await request(`/items/${story.id}/codex`, 'POST', { action: 'approve_proposal' })).status, 409);
  }
});

test('approving a brainstorm queues To Do until a separate implementation start with saved context', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('brainstormapproval');
  await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { status: 'brainstorm' });
  const base = `/items/${story.id}`;
  const saved = async () => (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
  await request(`${base}/codex`, 'POST', { message: 'Keep the checklist.' });
  await wait(story.id, r => r?.status === 'needs_input');
  // A normal reply is discussion, even when a proposal is waiting.
  await request(`${base}/codex`, 'POST', { message: 'Please clarify the proposal.' });
  const proposal = await wait(story.id, r => r?.status === 'needs_input');
  assert.equal((await saved()).status, 'brainstorm');
  const overviewEntry = async () => (await request('/codex/runs')).body.find(entry => entry.item.id === story.id);
  assert.equal((await overviewEntry()).status, 'needs_input');
  const started = await request(`${base}/codex`, 'POST', { action: 'approve_proposal', message: 'Use compact spacing.' });
  assert.equal(started.status, 200);
  assert.equal((await saved()).status, 'todo');
  assert.equal((await saved()).next_actor, 'user');
  assert.equal(started.body.id, proposal.id);
  assert.equal(started.body.worktree, null);
  assert.equal(started.body.attention, null);
  assert.ok(started.body.brainstorm_finished);
  assert.equal(await overviewEntry(), undefined);
  const discussion = (await request(`${base}/brainstorms/${proposal.brainstorm_thread_id}`)).body;
  assert.ok(discussion.closed_at);
  assert.ok(discussion.messages.some(n => n.author === 'user' && n.body === 'I approve the proposal.\n\nUse compact spacing.'));
  assert.equal((await request(`${base}/codex`, 'POST', { action: 'approve_proposal' })).status, 409);
  const implementation = await request(`${base}/codex`, 'POST');
  assert.equal(implementation.body.mode, 'implementation');
  assert.ok(implementation.body.worktree);
  assert.equal((await saved()).status, 'in_progress');
  const waiting = await wait(story.id, r => r?.pending.length === 1 || r?.status === 'failed');
  assert.equal(waiting.status, 'waiting', waiting.summary);
  assert.equal(waiting.pending[0].kind, 'approval');
  const notes = (await request(`${base}/notes`)).body;
  assert.ok(notes.some(n => n.author === 'codex' && n.body.includes('To Do')));
  await request(`${base}/codex/reply`, 'POST', { request_id: waiting.pending[0].id, decision: 'accept' });
  await wait(story.id, r => r?.status === 'review');
  assert.equal((await saved()).status, 'testing');
});

test('Ready for Review can explicitly return to a read-only Brainstorm and retain saved threads', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('brainstorm');
  const path = `/projects/${project.id}/items/${story.id}`;
  const base = `/items/${story.id}`;
  await request(path, 'PATCH', { status: 'testing' });
  const started = await request(`${base}/codex`, 'POST', { mode: 'brainstorm', message: 'Discuss review feedback before changing code.' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.mode, 'brainstorm');
  assert.equal((await wait(story.id, r => ['needs_input', 'failed'].includes(r?.status))).status, 'needs_input');
  let saved = (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
  assert.equal(saved.status, 'brainstorm');
  assert.equal(saved.next_actor, 'user');
  const first = (await request(`${base}/brainstorms`)).body[0];
  await request(`${base}/codex`, 'POST', { action: 'finish_brainstorm' });
  await wait(story.id, r => !!r?.brainstorm_finished);
  const log = (await request(`${base}/brainstorms/${first.id}`)).body;
  await request(path, 'PATCH', { status: 'testing' });
  await request(`${base}/codex`, 'POST', { mode: 'brainstorm' });
  await wait(story.id, r => r?.status === 'needs_input');
  assert.equal((await request(`${base}/brainstorms`)).body.length, 2);
  assert.deepEqual((await request(`${base}/brainstorms/${first.id}`)).body, log);
  await request(path, 'PATCH', { status: 'done' });
  assert.equal((await request(`${base}/codex`, 'POST', { mode: 'brainstorm' })).status, 400);
});

test('stopping a brainstorm restores the prior lane and preserves the rejected discussion', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('brainstorm');
  const base = `/items/${story.id}`;
  const items = `/projects/${project.id}/items`;
  await request(`${items}/${story.id}`, 'PATCH', { status: 'testing' });
  const started = await request(`${base}/codex`, 'POST', { mode: 'brainstorm', message: 'Discuss a change I might reject.' });
  assert.equal(started.status, 200);
  await wait(story.id, r => r?.status === 'needs_input');
  const threadPath = `${base}/brainstorms/${started.body.brainstorm_thread_id}`;
  const before = (await request(threadPath)).body;
  const stopped = await request(`${base}/codex`, 'POST', { action: 'stop_brainstorm' });
  assert.equal(stopped.status, 200, JSON.stringify(stopped.body));
  assert.equal(stopped.body.id, started.body.id);
  assert.equal(stopped.body.status, 'interrupted');
  assert.equal(stopped.body.attention, null);
  assert.deepEqual(stopped.body.pending, []);
  assert.equal(stopped.body.brainstorm_finished, 1);
  const saved = (await request(items)).body.find(i => i.id === story.id);
  assert.equal(saved.status, 'testing');
  assert.equal(saved.next_actor, 'user');
  assert.equal(saved.description, story.description);
  assert.deepEqual(saved.acceptance_criteria, story.acceptance_criteria);
  const thread = (await request(threadPath)).body;
  assert.ok(thread.closed_at);
  assert.ok(thread.dismissed_at);
  assert.deepEqual(thread.messages, before.messages);
  assert.equal((await request(`${base}/codex`, 'POST', { action: 'stop_brainstorm' })).status, 409);
  assert.equal((await request(`${base}/codex`, 'POST', { mode: 'brainstorm' })).status, 200);
  await wait(story.id, r => r?.status === 'needs_input');
  assert.equal((await request(`${base}/brainstorms`)).body.length, 2);
  await request(`${items}/${story.id}`, 'PATCH', { description: 'MODE:dismissedbrainstorm' });
  assert.equal((await request(`${base}/codex`, 'POST', { mode: 'implementation' })).status, 200);
  const result = await wait(story.id, r => ['review', 'failed'].includes(r?.status));
  assert.equal(result.status, 'review', result.summary);
});

test('stopping an active brainstorm clears its turn and returns a new Brainstorm story to Ideas', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('question');
  const base = `/items/${story.id}`;
  const items = `/projects/${project.id}/items`;
  await request(`${items}/${story.id}`, 'PATCH', { status: 'ideas' });
  assert.equal((await request(`${base}/codex`, 'POST', { mode: 'brainstorm' })).status, 200);
  await wait(story.id, r => r?.status === 'waiting');
  const stopped = await request(`${base}/codex`, 'POST', { action: 'stop_brainstorm' });
  assert.equal(stopped.status, 200, JSON.stringify(stopped.body));
  assert.equal(stopped.body.status, 'interrupted');
  assert.deepEqual(stopped.body.pending, []);
  assert.equal((await request(items)).body.find(i => i.id === story.id).status, 'ideas');
});

test('explicit implementation bypasses Ideas and Brainstorm; invalid mode is rejected', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const status of ['ideas', 'brainstorm']) {
    const story = await item(status === 'brainstorm' ? 'brainstorm' : 'implementation');
    await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { status });
    assert.equal((await request(`/items/${story.id}/codex`, 'POST', { mode: 'invalid' })).status, 400);
    assert.equal((await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id).status, status);
    if (status === 'brainstorm') {
      await request(`/items/${story.id}/codex`, 'POST');
      await wait(story.id, r => r?.status === 'needs_input');
      await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { description: 'MODE:implementation' });
    }
    const started = await request(`/items/${story.id}/codex`, 'POST', { mode: 'implementation' });
    assert.equal(started.status, 200);
    assert.equal(started.body.mode, 'implementation');
    assert.equal((await wait(story.id, r => ['review', 'failed'].includes(r?.status))).status, 'review');
  }
});

test('finished attention distinguishes questions, proposals and user actions and safely handles legacy or malformed output', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const kind of ['question', 'proposal', 'action_required', 'legacy_action', 'invalid', 'badoptions', 'legacy']) {
    const story = await item(kind === 'legacy' ? 'needsinput' : 'attention');
    await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { description: `MODE:${kind === 'legacy' ? 'needsinput' : 'attention'} ATTENTION:${kind}` });
    await request(`/items/${story.id}/codex`, 'POST');
    const run = await wait(story.id, r => r?.status === 'needs_input');
    const expected = kind === 'question' ? { kind, answer_type: 'multiple_choice', options: [{ label: 'Blue', value: 'Use blue.' }, { label: 'Green', value: 'Use green.' }] }
      : kind === 'action_required' ? { kind, answer_type: null, options: [], external_action: 'Restart the external service.' }
      : kind === 'proposal' ? { kind, answer_type: null, options: [] } : null;
    assert.deepEqual(run.attention, expected);
    assert.deepEqual((await request(`/items/${story.id}/codex`)).body.attention, expected);
    const action = kind === 'proposal' ? 'approve_proposal' : kind === 'action_required' ? 'retry' : undefined;
    const wrongAction = kind === 'proposal' ? 'retry' : 'approve_proposal';
    assert.equal((await request(`/items/${story.id}/codex`, 'POST', { action: wrongAction })).status, 409);
    assert.equal((await request(`/items/${story.id}/codex`, 'POST', { action: 'invalid' })).status, 400);
    const message = 'My editable answer. resume-check'.padEnd(10000, 'x');
    const started = await request(`/items/${story.id}/codex`, 'POST', { message, ...(action ? { action } : {}) });
    assert.equal(started.status, 200);
    assert.equal(started.body.attention, null);
    const complete = await wait(story.id, r => ['review', 'failed'].includes(r?.status));
    assert.equal(complete.status, 'review');
    assert.equal(complete.attention, null);
    if (action) {
      const notes = (await request(`/items/${story.id}/notes`)).body;
      const text = notes.map(note => note.body).join('');
      assert.ok(text.includes(message), 'Shortcut must preserve the full 10000-character reply');
      assert.ok(text.includes(action === 'retry' ? "I've completed the requested action. Please retry." : 'I approve the proposal.'));
    }
  }
});

test('conversation notes attribute replies to the user and include question choices without work-folder announcements', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const type of ['yes_no', 'multiple_choice', 'free_text']) {
    const story = await item('answertype');
    await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { description: `MODE:answertype ANSWER:${type}` });
    await request(`/items/${story.id}/codex`, 'POST', { message: 'My own reply.' });
    await wait(story.id, r => r?.status === 'needs_input');
    const notes = (await request(`/items/${story.id}/notes`)).body;
    assert.ok(notes.some(note => note.author === 'user' && note.body === 'My own reply.'));
    assert.ok(!notes.some(note => note.body.includes('Codex work requested in') || note.body.includes('Follow-up:')));
    const question = notes.find(note => note.author === 'codex' && note.body.includes('Which color should'));
    assert.ok(question);
    assert.equal(question.body.includes('Possible answers:'), type !== 'free_text');
    if (type !== 'free_text') assert.match(question.body, /- Yes\n- No/);
  }
  const proposal = await item('attention');
  await request(`/projects/${project.id}/items/${proposal.id}`, 'PATCH', { description: 'MODE:attention ATTENTION:proposal' });
  await request(`/items/${proposal.id}/codex`, 'POST');
  await wait(proposal.id, r => r?.status === 'needs_input');
  await request(`/items/${proposal.id}/codex`, 'POST', { action: 'approve_proposal', message: 'Keep the layout compact.' });
  await wait(proposal.id, r => r?.status === 'needs_input');
  assert.ok((await request(`/items/${proposal.id}/notes`)).body.some(note => note.author === 'user' && note.body === 'I approve the proposal.\n\nKeep the layout compact.'));
  const live = await item('question');
  await request(`/items/${live.id}/codex`, 'POST');
  const waiting = await wait(live.id, r => r?.pending?.length);
  assert.ok((await request(`/items/${live.id}/notes`)).body.some(note => note.author === 'codex' && /Which color\?[\s\S]*Possible answers:[\s\S]*Blue/.test(note.body)));
  await request(`/items/${live.id}/codex/reply`, 'POST', { request_id: waiting.pending[0].id, answers: { color: 'Blue' } });
  await wait(live.id, r => r?.status === 'review');
  assert.ok((await request(`/items/${live.id}/notes`)).body.some(note => note.author === 'user' && note.body === 'Blue'));
});

test('question answer types are explicit and legacy yes/no labels do not infer a type', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const type of ['yes_no', 'multiple_choice', 'free_text', 'legacy', 'unknown', 'badoptions']) {
    const story = await item('answertype');
    await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { description: `MODE:answertype ANSWER:${type}` });
    await request(`/items/${story.id}/codex`, 'POST');
    const run = await wait(story.id, r => r?.status === 'needs_input');
    if (['unknown', 'badoptions'].includes(type)) assert.equal(run.attention, null);
    else {
      assert.equal(run.attention.answer_type, type === 'legacy' ? 'free_text' : type);
      assert.deepEqual(run.attention.options, type === 'multiple_choice' ? [{ label: 'Yes', value: 'Yes' }, { label: 'No', value: 'No' }] : []);
      assert.deepEqual((await request(`/items/${story.id}/codex`)).body.attention, run.attention);
    }
  }
});

test('only valid explicit question suggestions are exposed in run attention', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const variant of ['valid', 'blank', 'long', 'invalid', 'proposal']) {
    const story = await item('suggestedanswer');
    await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { description: `MODE:suggestedanswer SUGGESTION:${variant}` });
    await request(`/items/${story.id}/codex`, 'POST');
    const run = await wait(story.id, r => r?.status === 'needs_input');
    assert.equal(run.attention.kind, variant === 'proposal' ? 'proposal' : 'question');
    assert.equal(run.attention.suggested_answer, variant === 'valid' ? 'Use the compact layout.' : undefined);
    assert.deepEqual(run.attention.options, []);
    assert.deepEqual((await request(`/items/${story.id}/codex`)).body.attention, run.attention);
  }
});

test('attention persists across restart and old runs have no inferred approval', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'devpilot-attention-'));
  const databasePath = join(directory, 'runs.sqlite');
  const { request, project, item, wait, restart } = await setup(t, databasePath);
  t.after(async () => { assert.ok(directory.startsWith(join(tmpdir(), 'devpilot-attention-'))); await rm(directory, { recursive: true, force: true }); });
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('attention');
  await request(`/items/${story.id}/codex`, 'POST');
  const run = await wait(story.id, r => r?.status === 'needs_input');
  assert.equal(run.attention?.kind, 'question');
  await restart();
  assert.deepEqual((await request(`/items/${story.id}/codex`)).body.attention, run.attention);
  await restart(db => {
    db.exec('alter table codex_runs drop column attention');
    db.prepare('delete from schema_migrations where name=?').run('023_codex_attention.sql');
  });
  assert.equal((await request(`/items/${story.id}/codex`)).body.attention, null);
});

test('session recovery is explicit, bypasses the occupied conversation and preserves story context', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'devpilot-recovery-'));
  const { request, project, item, wait, restart } = await setup(t, join(directory, 'runs.sqlite'));
  t.after(async () => { assert.ok(directory.startsWith(join(tmpdir(), 'devpilot-recovery-'))); await rm(directory, { recursive: true, force: true }); });
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('needsinput');
  await request(`/items/${story.id}/codex`, 'POST', { message: 'yes' });
  const original = await wait(story.id, r => r?.status === 'needs_input');
  await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { description: 'MODE:recoverwriter' });
  await restart(db => db.prepare("update codex_runs set status='failed',thread_id='locked-thread',summary='thread locked-thread already has an active writer' where id=?").run(original.id));
  const failed = (await request(`/items/${story.id}/codex`)).body;
  assert.equal(failed.id, original.id);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.recovery_available, true);
  assert.equal(failed.recovery_status, null);
  const started = await request(`/items/${story.id}/codex`, 'POST', { action: 'recover_session' });
  assert.equal(started.status, 200);
  assert.notEqual(started.body.id, original.id);
  const recovered = await wait(story.id, r => r?.status === 'needs_input' && r.recovery_status === 'recovered');
  assert.equal(recovered.thread_id, 'fixture-thread');
  assert.equal(recovered.recovery_available, false);
  assert.equal((await request(`/items/${story.id}/codex`, 'POST', { action: 'recover_session' })).status, 409);
  await restart();
  assert.equal((await request(`/items/${story.id}/codex`)).body.recovery_status, 'recovered');
  const notes = (await request(`/items/${story.id}/notes`)).body;
  assert.ok(notes.some(note => note.body.includes('session recovered')));
  const broken = await item('needsinput');
  await request(`/items/${broken.id}/codex`, 'POST');
  const brokenRun = await wait(broken.id, r => r?.status === 'needs_input');
  await request(`/projects/${project.id}/items/${broken.id}`, 'PATCH', { description: 'MODE:recoverfail' });
  await restart(db => db.prepare("update codex_runs set status='failed',thread_id='locked-thread',summary='thread locked-thread already has an active writer' where id=?").run(brokenRun.id));
  assert.equal((await request(`/items/${broken.id}/codex`, 'POST', { action: 'recover_session' })).status, 200);
  const recoveryFailure = await wait(broken.id, r => r?.status === 'failed');
  assert.equal(recoveryFailure.recovery_status, 'failed');
  assert.match(recoveryFailure.summary, /could not start a turn/);
  assert.equal((await request(`/items/${broken.id}/codex`, 'POST', { action: 'recover_session' })).status, 409);
  const failureNotes = (await request(`/items/${broken.id}/notes`)).body;
  assert.ok(!failureNotes.some(note => note.body.includes('session recovered')));
});

test('Brainstorm upgrade preserves existing cards, notes, history, run records and foreign keys', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'devpilot-brainstorm-'));
  const databasePath = join(directory, 'upgrade.sqlite');
  t.after(async () => { assert.ok(directory.startsWith(join(tmpdir(), 'devpilot-brainstorm-'))); await rm(directory, { recursive: true, force: true }); });
  let db = new DatabaseSync(databasePath);
  db.exec('pragma foreign_keys=on; create table schema_migrations(name text primary key)');
  for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql') && n < '022').sort()) {
    db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
    db.prepare('insert into schema_migrations values (?)').run(name);
  }
  db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
  const workspace = new Workspace(db);
  const project = seedBoard(workspace, 'owner', 'Existing project');
  const story = { id: 'existing-story' };
  workspace.asActor('user', () => {
    db.prepare(`insert into items(id,project_id,title,description,status,type,priority,created_at,updated_at)
      values(?,?,'Existing idea','Keep me','ideas','idea','medium','2026-01-01','2026-01-01')`).run(story.id, project.id);
    db.prepare(`insert into notes(id,item_id,body,author,created_at)
      values('existing-note',?,'Existing note','user','2026-01-01')`).run(story.id);
  }, 'owner');
  db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)')
    .run('existing-run', story.id, project.id, cwd, 'needs_input', 'now', 'now');
  const tables = ['items', 'notes', 'item_activity'];
  const columns = tables.map(table => db.prepare(`pragma table_info(${table})`).all().map(column => column.name).join(','));
  const before = tables.map(table => db.prepare(`select * from ${table}`).all());
  db.close();
  const server = await startLocalServer({ port: 0, databasePath, codexCommand: command });
  await server.close();
  db = new DatabaseSync(databasePath);
  try {
    tables.forEach((table, i) => assert.deepEqual(db.prepare(`select ${columns[i]} from ${table}`).all(), before[i]));
    assert.deepEqual({ ...db.prepare('select forked_from_id,forked_from_number from items where id=?').get(story.id) }, { forked_from_id: null, forked_from_number: null });
    assert.equal(db.prepare('select mode from codex_runs where id=?').get('existing-run').mode, 'implementation');
    assert.deepEqual(db.prepare('pragma foreign_key_check').all(), []);
    db.exec('pragma foreign_keys=on');
    db.prepare('update items set status=? where id=?').run('brainstorm', story.id);
    assert.ok(db.prepare("select * from item_activity where item_id=? and field='status' and new_value=?").get(story.id, JSON.stringify('brainstorm')));
    assert.throws(() => db.prepare('update items set status=? where id=?').run('invalid', story.id));
    db.prepare('delete from items where id=?').run(story.id);
    assert.equal(db.prepare('select count(*) as count from notes').get().count, 0);
    assert.equal(db.prepare('select count(*) as count from codex_runs').get().count, 0);
  } finally { db.close(); }
});

test('local run receives story context and notes, streams progress and hands work to user review', async t => {
  const { request, project, item, wait } = await setup(t);
  const story = await item('context');
  assert.equal((await request(`/items/${story.id}/codex`, 'POST')).status, 400);
  assert.equal((await request(`/projects/${project.id}/codex`, 'PUT', { cwd })).status, 200);
  await request(`/items/${story.id}/notes`, 'POST', { body: 'Important story note' });
  assert.equal((await request(`/items/${story.id}/codex`, 'POST')).status, 200);
  const run = await wait(story.id, r => r?.status === 'review');
  assert.equal(run.thread_id, 'fixture-thread');
  const saved = (await request(`/projects/${project.id}/items`)).body[0];
  assert.equal(saved.status, 'testing');
  assert.equal(saved.next_actor, 'user');
  const notes = (await request(`/items/${story.id}/notes`)).body;
  assert.ok(notes.some(n => n.author === 'codex' && /Reading the project/.test(n.body)));
  assert.ok(notes.some(n => /Implemented and checked/.test(n.body)));
});

test('Codex handoffs leave next action retired and context uses notes plus history', async t => {
  const { request, project, item, wait } = await setup(t);
  const story = await item('context');
  await request('/projects/' + project.id + '/codex', 'PUT', { cwd });
  assert.equal((await request('/projects/' + project.id + '/items/' + story.id, 'PATCH', { next_action: 'Retired secret action', priority: 'high' })).status, 200);
  await request('/items/' + story.id + '/notes', 'POST', { body: 'Important story note' });
  await request('/items/' + story.id + '/codex', 'POST');
  const run = await wait(story.id, r => ['review', 'failed'].includes(r?.status));
  assert.equal(run.status, 'review');
  const saved = (await request('/projects/' + project.id + '/items')).body[0];
  assert.equal(saved.next_action, '');
  const history = (await request('/items/' + story.id + '/activity')).body;
  assert.ok(history.every(event => event.field !== 'next_action'));
});

test('remembered approvals survive restart for the same worktree and do not cross card folders', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'devpilot-remembered-'));
  const { request, project, item, wait, restart } = await setup(t, join(directory, 'runs.sqlite'));
  t.after(async () => { assert.ok(directory.startsWith(join(tmpdir(), 'devpilot-remembered-'))); await rm(directory, { recursive: true, force: true }); });
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const first = await item('approval');
  await request(`/items/${first.id}/codex`, 'POST');
  const pending = (await wait(first.id, r => r?.pending?.length)).pending[0];
  assert.equal(pending.canRemember, true);
  assert.equal((await request(`/items/${first.id}/codex/reply`, 'POST', { request_id: pending.id, decision: 'acceptRemembered' })).status, 200);
  await wait(first.id, r => r?.status === 'review');
  for (const reboot of [false, true]) {
    if (reboot) await restart();
    await request(`/items/${first.id}/codex`, 'POST');
    const run = await wait(first.id, r => ['waiting', 'review', 'failed'].includes(r?.status));
    assert.equal(run.status, 'review');
    assert.deepEqual(run.pending, []);
  }
  const next = await item('approval');
  await request(`/items/${next.id}/codex`, 'POST');
  assert.equal((await wait(next.id, r => r?.status === 'waiting')).pending[0].canRemember, true);
});

test('conflict recovery backs up before launch and prepares only staged compatible resolutions', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('conflictrecovery'), base = `/items/${story.id}/codex`;
  assert.equal((await request(base, 'POST', { action: 'resolve_conflicts' })).status, 409);
  await request(base, 'POST');
  const run = await wait(story.id, r => r?.status === 'review');
  const file = `conflict-${story.id}.txt`;
  await writeFile(join(run.cwd, file), 'card\n');
  await writeFile(join(cwd, file), 'target\n'); git('add', file); git('commit', '-m', 'target for recovery');
  git('update-ref', integrationRef(project.id), 'HEAD');
  assert.equal((await request(`${base}/prepare`, 'POST', {})).status, 409);
  const head = git('rev-parse', 'HEAD');
  const conflicted = (await request(base)).body;
  assert.equal(conflicted.worktree.conflicted, true);
  const updatedTitle = 'Keep compatible conflict resolutions';
  assert.equal((await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { title: updatedTitle })).status, 200);
  const started = await request(base, 'POST', { mode: 'implementation', action: 'resolve_conflicts' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const prepared = await wait(story.id, r => r?.worktree?.status === 'prepared');
  assert.equal(prepared.status, 'review');
  assert.equal(git('show', '-s', '--format=%B', prepared.worktree.review_head),
    `Resolve main merge conflicts for “${updatedTitle}”\n\nDevPilot card #${story.card_number}`);
  assert.equal(git('rev-parse', `${prepared.worktree.review_head}^2`), head);
  assert.equal(git('rev-parse', 'HEAD'), head, 'recovery never merges main');
  const notes = (await request(`/items/${story.id}/notes`)).body;
  assert.ok(notes.some(n => n.author === 'codex' && n.body.includes('Conflict recovery backup:')));
  assert.equal((await request(base, 'POST', { action: 'resolve_conflicts' })).status, 409);
  assert.equal((await request('/items/not-owned/codex', 'POST', { action: 'resolve_conflicts' })).status, 404);
  const saved = (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
  assert.equal(saved.status, 'testing'); assert.equal(saved.next_actor, 'user');
});

test('approval advances local main to the exact tested version and protects existing files', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex/permissions`, 'PUT', { auto_approve: true });
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('implementation'), base = `/items/${story.id}/codex`;
  const started = await request(base, 'POST');
  assert.equal(started.status, 200);
  const run = await wait(story.id, r => r?.status === 'review');
  const head = git('rev-parse', 'HEAD');
  const filename = `${story.id}.txt`;
  await writeFile(join(run.cwd, filename), 'card result');
  assert.equal(git('rev-parse', 'HEAD'), head, 'completion must not merge');
  assert.equal((await request(`${base}/merge`, 'POST', {})).status, 409);
  const prepared = await request(`${base}/prepare`, 'POST', {});
  assert.equal(prepared.status, 200, JSON.stringify(prepared.body));
  assert.equal(prepared.body.worktree.status, 'prepared');
  assert.equal(prepared.body.preview.status, 'failed');
  assert.match(prepared.body.preview.error, /package.json/);
  assert.equal((await request(`${base}/merge`, 'POST', {})).status, 409);
  const { review_head, review_base } = prepared.body.worktree;
  const approval = { approved: true, head: review_head, base: review_base };
  const stashPath = `/projects/${project.id}/git-stashes`;
  const untracked = join(cwd, `untracked-${story.id}.txt`);
  await writeFile(untracked, 'unsaved main changes');
  const blocked = await request(`${base}/merge`, 'POST', approval);
  assert.equal(blocked.status, 409);
  const stashes = (await request(stashPath)).body;
  assert.deepEqual(blocked.body.stashWorktree, stashes.worktrees.find(tree => tree.branch === 'main'));
  const stashed = await request(stashPath, 'POST', { worktree: blocked.body.stashWorktree, includeUntracked: true });
  assert.equal(stashed.status, 200, JSON.stringify(stashed.body));
  assert.equal(git('rev-parse', 'HEAD'), head, 'saving the stash must not retry the merge');
  assert.equal((await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id).status, 'testing');
  assert.equal((await request(stashPath)).body.entries.length, stashes.entries.length + 1);
  await assert.rejects(readFile(untracked), { code: 'ENOENT' });
  await appendFile(join(cwd, '.git', 'info', 'exclude'), '\n/' + filename + '\n');
  await writeFile(join(cwd, filename), 'ignored local file');
  const ignored = await request(`${base}/merge`, 'POST', approval);
  assert.equal(ignored.status, 409);
  assert.equal(ignored.body.stashWorktree, undefined, 'ignored collisions are not stashable');
  assert.equal(await readFile(join(cwd, filename), 'utf8'), 'ignored local file');
  assert.equal(git('rev-parse', 'HEAD'), head);
  await rm(join(cwd, filename));
  const accepted = await request(`${base}/merge`, 'POST', approval);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(accepted.body.worktree.status, 'accepted');
  assert.equal(git('rev-parse', 'HEAD'), review_head);
  const saved = (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
  assert.equal(saved.status, 'done'); assert.equal(saved.next_actor, null);
  await writeFile(join(run.cwd, filename), 'unaccepted edit');
  git('-C', run.cwd, 'add', filename);
  git('-C', run.cwd, 'commit', '-m', 'Unaccepted commit');
  assert.equal(git('rev-parse', 'refs/devpilot/accepted/' + story.id), review_head);
  const releasePath = `/projects/${project.id}/planning`;
  const preview = await request(releasePath + '/preview', 'POST', {});
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.equal(preview.body.ready, true, JSON.stringify(preview.body));
  assert.equal(preview.body.stories[0].head, review_head);
  const published = await request(releasePath + '/publish', 'POST', { token: preview.body.token, notes: 'Approved changes' });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  assert.equal(await readFile(join(cwd, filename), 'utf8'), 'card result');
  assert.equal(git('rev-parse', 'HEAD'), published.body.commit);
  assert.equal((await request('/items/not-owned/codex/prepare', 'POST', {})).status, 404);
  assert.equal((await request('/items/not-owned/codex/start-preview', 'POST', {})).status, 404);
});

test('a reopened legacy direct card reuses its previously published worktree', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dp-merged-direct-'));
  const { request, project, item, wait, restart } = await setup(t, join(directory, 'workspace.sqlite'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const projectPath = `/projects/${project.id}`;
  const configured = await request(`${projectPath}/codex`, 'PUT', { cwd });
  assert.equal(configured.status, 200);
  const story = await item('modelselection');
  const base = `/items/${story.id}/codex`;
  assert.equal((await request(base, 'POST')).status, 200);
  const isolated = await wait(story.id, run => run?.status === 'review');
  const filename = `${story.id}.txt`;
  await writeFile(join(isolated.cwd, filename), 'merged result');

  const prepared = await request(`${base}/prepare`, 'POST', {});
  assert.equal(prepared.status, 200, JSON.stringify(prepared.body));
  const { review_head, review_base } = prepared.body.worktree;
  const accepted = await request(`${base}/merge`, 'POST', { approved: true, head: review_head, base: review_base });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(accepted.body.worktree.status, 'accepted');
  assert.equal(await readFile(join(isolated.cwd, filename), 'utf8'), 'merged result');
  assert.equal(await readFile(join(cwd, filename), 'utf8'), 'merged result');
  const planningPath = `${projectPath}/planning`;
  const draft = await request(`${planningPath}/preview`, 'POST', {});
  assert.equal(draft.body.ready, true, JSON.stringify(draft.body));
  const published = await request(`${planningPath}/publish`, 'POST', { token: draft.body.token, notes: 'Published worktree changes.' });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  assert.equal((await request(base)).body.worktree.status, 'merged');
  assert.equal((await request(`${projectPath}/items/${story.id}`, 'PATCH', { status: 'testing' })).status, 200);

  await restart(db => {
    db.prepare("update codex_runs set cwd=?, workspace_mode='direct' where id=?")
      .run(configured.body.cwd, isolated.id);
  });
  const switched = await request(base, 'POST', { message: 'Continue implementation.' });
  assert.equal(switched.status, 200, JSON.stringify(switched.body));
  assert.equal(switched.body.worktree.status, 'working');
  assert.equal(switched.body.cwd, isolated.cwd);
  const reviewed = await wait(story.id, run => run?.status === 'review');
  assert.match(reviewed.summary, /^start:/);
  assert.equal(await readFile(join(isolated.cwd, filename), 'utf8'), 'merged result');
  assert.equal(await readFile(join(cwd, filename), 'utf8'), 'merged result');

  await restart();
  assert.equal((await request(base, 'POST', { message: 'Follow up.' })).status, 200);
  const continued = await wait(story.id, run => run?.status === 'review');
  assert.equal(continued.cwd, isolated.cwd);
  assert.match(continued.summary, /^resume:/);
});

test('acceptance stops only its own preview and rejected approval preserves it', async t => {
  const db = new DatabaseSync(':memory:');
  for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(name => name.endsWith('.sql')).sort())
    db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
  db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
  const workspace = new Workspace(db);
  const runs = new CodexRuns(db, workspace, command, { command: (card, port) =>
    [process.execPath, fileURLToPath(new URL('./fixtures/preview-server.mjs', import.meta.url)), String(port)] });
  t.after(async () => { await runs.close(); db.close(); });
  const project = seedBoard(workspace, 'owner', 'Project');
  const story = workspace.saveItem('owner', project.id, { title: 'Story', description: '', type: 'task', priority: 'medium', status: 'testing', next_actor: 'user' });
  const card = runs.ensureWorktree('owner', story, cwd);
  await runs.integrate('owner', story.id, 'prepare');
  await runs.previews.start('other', card);
  for (let n = 0; n < 400 && [story.id, 'other'].some(id => runs.previews.state(id).status !== 'running'); n++)
    await new Promise(resolve => setTimeout(resolve, 30));
  let url = runs.previews.state(story.id).url;
  const otherUrl = runs.previews.state('other').url;
  assert.equal(runs.previews.state(story.id).status, 'running');
  await runs.integrate('owner', story.id, 'prepare');
  for (let n = 0; n < 400 && runs.previews.state(story.id).status === 'starting'; n++)
    await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(runs.previews.state(story.id).status, 'running');
  await assert.rejects(fetch(url), 'the previous preview must be stopped');
  url = runs.previews.state(story.id).url;
  assert.equal((await fetch(runs.previews.state(story.id).url)).status, 200);
  assert.equal((await fetch(otherUrl)).status, 200);
  await assert.rejects(runs.integrate('owner', story.id, 'merge', {}), /Explicit approval/);
  assert.equal(workspace.item(story.id, 'owner').status, 'testing');
  assert.equal((await fetch(url)).status, 200);
  const prepared = runs.worktree('owner', story.id);
  const changed = join(card.path, 'unreviewed.txt');
  await writeFile(changed, 'unreviewed change');
  await assert.rejects(runs.integrate('owner', story.id, 'merge', { approved: true, head: prepared.review_head, base: prepared.review_base }), /tested source or target changed/);
  assert.equal(workspace.item(story.id, 'owner').status, 'testing');
  assert.equal((await fetch(url)).status, 200);
  await rm(changed);
  await runs.integrate('owner', story.id, 'merge', { approved: true, head: prepared.review_head, base: prepared.review_base });
  assert.equal(runs.previews.state(story.id).status, 'stopped');
  await assert.rejects(fetch(url));
  assert.equal((await fetch(otherUrl)).status, 200);
  assert.equal(workspace.item(story.id, 'owner').status, 'done');
  await assert.rejects(runs.preview('owner', story.id, 'start-preview'), /accepted/i);
  assert.equal(runs.previews.state(story.id).status, 'stopped');
});

test('manual merge retains the worktree and prevents managed merging until explicitly reselected', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('implementation'), base = `/items/${story.id}/codex`;
  await request(base, 'POST'); await wait(story.id, r => r?.status === 'review');
  const manual = await request(`${base}/manual`, 'POST', {});
  assert.equal(manual.body.worktree.merge_mode, 'manual');
  assert.equal((await request(`${base}/prepare`, 'POST', {})).status, 409);
  assert.equal((await request(base)).body.preview.status, 'stopped');
  assert.equal((await request(`${base}/merge`, 'POST', { approved: true })).status, 409);
  const managed = await request(`${base}/managed`, 'POST', {});
  assert.equal(managed.body.worktree.merge_mode, 'managed');
  assert.equal(managed.body.worktree.review_head, null);
  const preview = await request(`${base}/start-preview`, 'POST', {});
  assert.equal(preview.status, 200);
  assert.equal(preview.body.preview.status, 'failed');
  assert.match(preview.body.preview.error, /package.json/);
  assert.equal((await request(`${base}/stop-preview`, 'POST', {})).body.preview.status, 'stopped');
});

test('remembered approvals isolate exact command, folder, project and user and reject extra permissions', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(name => name.endsWith('.sql')).sort())
      db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
    for (const id of ['owner', 'other']) db.prepare('insert into users values(?,?,?,?)').run(id, id, 'salt', 'hash');
    const workspace = new Workspace(db);
    const runs = new CodexRuns(db, workspace, command);
    const project = seedBoard(workspace, 'owner', 'Approval project');
    const secondProject = seedBoard(workspace, 'owner', 'Other project');
    const otherProject = seedBoard(workspace, 'other', 'Other account project');
    const method = 'item/commandExecution/requestApproval';
    const params = { threadId: 'thread', itemId: 'command', cwd, command: 'npm run build' };
    db.prepare('insert into codex_command_approvals values(?,?,?,?,?)').run('owner', project.id, cwd, params.command, 'now');
    const cases = [
      { label: 'exact', auto: true },
      { label: 'current protocol metadata', params: { startedAtMs: 1794618000000, kind: 'command' }, auto: true },
      { label: 'local environment from actual approval payload', params: { startedAtMs: 1794620359910, kind: 'command', environmentId: 'local', commandActions: [{ type: 'unknown', command: 'npm run build' }], proposedExecpolicyAmendment: ['npm', 'run', 'build'], availableDecisions: ['accept', { acceptWithExecpolicyAmendment: { execpolicy_amendment: ['npm', 'run', 'build'] } }, 'cancel'] }, auto: true },
      { label: 'human checkpoint', params: { startedAtMs: 1794618000000, kind: 'humanCommand' }, ineligible: true },
      { label: 'terminal input', params: { kind: 'writeStdin' }, ineligible: true },
      { label: 'different environment', params: { environmentId: 'remote' }, ineligible: true },
      { label: 'different arguments', params: { command: 'npm run build -- --prod' } },
      { label: 'different whitespace', params: { command: 'npm  run build' } },
      { label: 'different folder', params: { cwd: join(cwd, 'dev-server') } },
      { label: 'different project', project: secondProject },
      { label: 'different user', user: 'other', project: otherProject },
      { label: 'network permission', params: { networkApprovalContext: { host: 'example.com', protocol: 'https' } }, ineligible: true },
      { label: 'filesystem permission', params: { additionalPermissions: { fileSystem: { write: [cwd] } } }, ineligible: true },
      { label: 'write root', params: { grantRoot: cwd }, ineligible: true },
      { label: 'network policy', params: { proposedNetworkPolicyAmendments: [{ host: 'example.com' }] }, ineligible: true },
      { label: 'unknown future permission', params: { futurePermission: true }, ineligible: true },
      { label: 'missing command', params: { command: undefined }, ineligible: true },
      { label: 'blank command', params: { command: ' ' }, ineligible: true },
      { label: 'missing cwd', params: { cwd: undefined }, ineligible: true },
      { label: 'relative cwd', params: { cwd: '.' }, ineligible: true },
      { label: 'accept unavailable', params: { availableDecisions: ['decline'] }, ineligible: true },
      { label: 'file request', method: 'item/fileChange/requestApproval', ineligible: true },
    ];
    for (const example of cases) {
      const userId = example.user ?? 'owner';
      const projectId = (example.project ?? project).id;
      const story = workspace.saveItem(userId, projectId, { title: example.label, description: '', type: 'task', priority: 'medium', status: 'in_progress' });
      const messages = [];
      const run = { id: story.id, userId, itemId: story.id, projectId, threadId: 'thread', pending: [], items: new Map(), rpc: { send: value => messages.push(value) } };
      db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)')
        .run(run.id, story.id, projectId, cwd, 'running', 'now', 'now');
      runs.live.set(run.id, run);
      runs.event(run, { id: 1, method: example.method ?? method, params: { ...params, ...example.params } });
      if (example.auto) {
        assert.deepEqual(messages, [{ id: 1, result: { decision: 'accept' } }], example.label);
        assert.equal(run.pending.length, 0);
        assert.match(workspace.notes(userId, story.id).at(-1).body, /remembered approval/);
        assert.ok(db.prepare('select body from notes where item_id=? order by rowid desc limit 1').get(story.id).body.endsWith('\n\n```text\nnpm run build\n```'));
      } else {
        assert.deepEqual(messages, [], example.label);
        assert.equal(run.pending.length, 1, example.label);
        assert.equal(run.pending[0].canRemember, !example.ineligible, example.label);
        const requestedCommand = { ...params, ...example.params }.command;
        if (requestedCommand) assert.ok(db.prepare('select body from notes where item_id=? order by rowid desc limit 1').get(story.id).body.endsWith(`\n\n\`\`\`text\n${requestedCommand}\n\`\`\``));
        if (example.ineligible) {
          assert.throws(() => runs.reply(userId, story.id, { request_id: 1, decision: 'acceptRemembered' }), /cannot use remembered/, example.label);
          assert.equal(run.pending.length, 1);
          assert.deepEqual(messages, []);
        } else {
          // Once and decline never expand the existing stored rule.
          runs.reply(userId, story.id, { request_id: 1, decision: example.label === 'different whitespace' ? 'decline' : 'accept' });
        }
      }
      assert.equal(db.prepare('select count(*) as count from codex_command_approvals').get().count, 1);
    }
    // A grant for another user in the same project cannot match the current user.
    db.prepare('update codex_command_approvals set user_id=?').run('other');
    const story = workspace.saveItem('owner', project.id, { title: 'Owner isolation', description: '', type: 'task', priority: 'medium', status: 'in_progress' });
    const run = { id: story.id, userId: 'owner', itemId: story.id, projectId: project.id, pending: [], items: new Map(), rpc: { send: () => assert.fail('Another user grant was reused') } };
    runs.event(run, { id: 2, method, params });
    assert.equal(run.pending.length, 1);
  } finally { db.close(); }
});

test('pending approvals and questions require an explicit validated reply on the story', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const mode of ['approval', 'question']) {
    const story = await item(mode);
    await request(`/items/${story.id}/codex`, 'POST');
    const run = await wait(story.id, r => r?.pending?.length);
    const pending = run.pending[0];
    const overview = await request('/codex/runs');
    assert.equal(overview.status, 200);
    const entry = overview.body.find(entry => entry.item.id === story.id);
    assert.ok(entry);
    assert.equal(entry.status, 'waiting');
    assert.equal(entry.approval, mode === 'approval');
    assert.equal((await request(`/items/${story.id}/codex/reply`, 'POST', { request_id: pending.id, decision: 'acceptForSession' })).status, 400);
    const value = mode === 'approval' ? { decision: 'accept' } : { answers: { color: 'Blue' } };
    assert.equal((await request(`/items/${story.id}/codex/reply`, 'POST', { request_id: pending.id, ...value })).status, 200);
    await wait(story.id, r => r?.status === 'review');
    const reviewed = (await request('/codex/runs')).body.find(entry => entry.item.id === story.id);
    assert.equal(reviewed?.item.status, 'testing');
    assert.equal(reviewed?.status, 'review');
    assert.equal((await request(`/items/${story.id}/codex/reply`, 'POST', { request_id: pending.id, ...value })).status, 409);
  }
});

test('ownership and per-card locks protect concurrent isolated sessions', async t => {
  const { request, project, item, wait } = await setup(t);
  const otherProject = (await request('/projects', 'POST', { name: 'Other project' })).body;
  await connectBoard(request, otherProject);
  await request(`/projects/${otherProject.id}/codex`, 'PUT', { cwd });
  const otherStory = (await request(`/projects/${otherProject.id}/items`, 'POST', { title: 'Other story', description: '', type: 'feature', priority: 'medium', status: 'todo' })).body;
  assert.equal((await request(`/projects/${project.id}/codex`, 'PUT', { cwd: 'relative' })).status, 400);
  assert.equal((await request('/projects/not-owned/codex', 'PUT', { cwd })).status, 404);
  assert.equal((await request('/items/not-owned/codex', 'POST')).status, 404);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const first = await item('hang');
  const second = await item('hang');
  await request(`/items/${first.id}/codex`, 'POST');
  await wait(first.id, r => r?.status === 'running');
  assert.equal((await request(`/items/${otherStory.id}/codex`, 'POST')).status, 200);
  assert.equal((await request(`/items/${second.id}/codex`, 'POST')).status, 200);
  assert.equal((await request(`/items/${first.id}/codex`, 'POST')).status, 409);
  const firstRun = (await request(`/items/${first.id}/codex`)).body;
  const secondRun = await wait(second.id, r => r?.status === 'running');
  assert.notEqual(firstRun.cwd, secondRun.cwd);
  assert.notEqual(firstRun.worktree.branch, secondRun.worktree.branch);
  assert.equal((await request(`/projects/${project.id}/codex`, 'PUT', { cwd })).status, 409);
  await request(`/items/${first.id}/codex/stop`, 'POST');
  await wait(first.id, r => r?.status === 'interrupted');
  assert.ok((await request(`/items/${first.id}/notes`)).body.some(n => /acknowledged the stop/.test(n.body)));
  assert.equal((await request(`/items/${second.id}/codex`)).body.status, 'running');
  const resumed = await request(`/items/${first.id}/codex`, 'POST');
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.cwd, firstRun.cwd);
});

test('a long valid answer is delivered once and preserved completely in story notes', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('longquestion');
  await request(`/items/${story.id}/codex`, 'POST');
  const run = await wait(story.id, r => r?.pending?.length);
  const answer = 'x'.repeat(10000);
  const response = await request(`/items/${story.id}/codex/reply`, 'POST', { request_id: run.pending[0].id, answers: { color: answer } });
  assert.equal(response.status, 200);
  await wait(story.id, r => r?.status === 'review');
  const notes = (await request(`/items/${story.id}/notes`)).body.filter(n => n.author === 'user');
  assert.ok(notes.map(n => n.body).join('').includes(answer));
});

test('process failure and a completed question hand control to the user without marking Done', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const crash = await item('crash');
  await request(`/items/${crash.id}/codex`, 'POST');
  await wait(crash.id, r => r?.status === 'failed');
  const question = await item('needsinput');
  await request(`/items/${question.id}/codex`, 'POST');
  await wait(question.id, r => r?.status === 'needs_input');
  assert.equal((await request(`/items/${question.id}/codex`, 'POST', { message: 'Use blue. resume-check' })).status, 200);
  await wait(question.id, r => r?.status === 'review');
  const saved = (await request(`/projects/${project.id}/items`)).body;
  assert.ok(saved.every(i => i.status !== 'done'));
});

test('file proposals are previewable and explicit declines reach Codex without granting permission', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const mode of ['file', 'decline']) {
    const story = await item(mode);
    await request(`/items/${story.id}/codex`, 'POST');
    const run = await wait(story.id, r => r?.pending?.length);
    if (mode === 'file') assert.equal(run.pending[0].item.changes[0].diff, '+example');
    const response = await request(`/items/${story.id}/codex/reply`, 'POST', { request_id: run.pending[0].id, decision: 'decline' });
    assert.equal(response.status, 200);
    await wait(story.id, r => r?.status === 'review');
  }
});

test('restart clears orphaned approvals, preserves the folder and resumes the saved thread', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'devpilot-codex-'));
  const { request, project, item, wait, restart } = await setup(t, join(directory, 'runs.sqlite'));
  t.after(async () => { assert.ok(directory.startsWith(join(tmpdir(), 'devpilot-codex-'))); await rm(directory, { recursive: true, force: true }); });
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('needsinput');
  await request(`/items/${story.id}/codex`, 'POST');
  await wait(story.id, r => r?.status === 'needs_input');
  await restart(db => db.prepare("update codex_runs set status='waiting',pending='[{\"id\":123}]'").run());
  const state = (await request(`/items/${story.id}/codex`)).body;
  assert.equal(state.status, 'interrupted');
  assert.deepEqual(state.pending, []);
  assert.equal((await request(`/projects/${project.id}/codex`)).body.cwd, cwd.replace(/[\\/]$/, ''));
  assert.equal((await request(`/items/${story.id}/codex/reply`, 'POST', { request_id: 123, decision: 'accept' })).status, 409);
  assert.equal((await request(`/items/${story.id}/codex`, 'POST', { message: 'resume-check' })).status, 200);
  await wait(story.id, r => r?.status === 'review');
});

test('malformed App Server output becomes an actionable failure', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('malformed');
  await request(`/items/${story.id}/codex`, 'POST');
  const run = await wait(story.id, r => r?.status === 'failed');
  assert.match(run.summary, /invalid response/);
  const saved = (await request(`/projects/${project.id}/items`)).body[0];
  assert.equal(saved.next_actor, 'user');
});

test('a start awaiting folder validation cannot launch after shutdown begins', async t => {
  const db = new DatabaseSync(':memory:');
  for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort())
    db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
  db.prepare('insert into users values (?,?,?,?)').run('owner', 'owner', 'unused', 'unused');
  const workspace = new Workspace(db);
  const project = seedBoard(workspace, 'owner', 'Shutdown project');
  const story = workspace.saveItem('owner', project.id, { title: 'Shutdown story', description: '', status: 'todo', type: 'task', priority: 'medium' });
  const runs = new CodexRuns(db, workspace, command);
  t.after(async () => { await runs.close(); db.close(); });
  await runs.configure('owner', project.id, { cwd });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  // Hold only the filesystem boundary to reproduce the shutdown interleaving.
  runs.folder = async () => { await gate; return cwd; };
  const starting = runs.start('owner', story.id);
  await runs.close();
  release();
  await assert.rejects(starting, /shutting down/);
  assert.equal(runs.state('owner', story.id), null);
});

test('startup preserves Codex data when the original migration filename was already applied', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'devpilot-codex-migration-'));
  const { request, project, item, wait, restart } = await setup(t, join(directory, 'runs.sqlite'));
  t.after(async () => { assert.ok(directory.startsWith(join(tmpdir(), 'devpilot-codex-migration-'))); await rm(directory, { recursive: true, force: true }); });
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('needsinput');
  await request(`/items/${story.id}/notes`, 'POST', { body: 'Keep this note during migration.' });
  await request(`/items/${story.id}/codex`, 'POST');
  const original = await wait(story.id, r => r?.status === 'needs_input');
  await restart(db => db.prepare("update schema_migrations set name='019_codex_runs.sql' where name='020_codex_runs.sql'").run());
  const recovered = (await request(`/items/${story.id}/codex`)).body;
  assert.equal(recovered.id, original.id);
  assert.equal(recovered.thread_id, original.thread_id);
  assert.equal((await request(`/projects/${project.id}/codex`)).body.cwd, cwd);
  assert.ok((await request(`/items/${story.id}/notes`)).body.some(n => n.body === 'Keep this note during migration.'));
  // The successful migration is recorded, so subsequent starts also succeed.
  await restart();
  assert.equal((await request(`/items/${story.id}/codex`)).body.id, original.id);
});

test('standalone agents do not inherit the parent desktop launch identity or tool pipe', async t => {
  const values = { CODEX_WINDOWS_REGISTERED_CORE: '1', CODEX_APP_TOOLS_PIPE_PATH: 'parent-only-pipe', CODEX_THREAD_ID: 'parent-thread', DEVPILOT_EXPECT_CODEX_HOME: process.env.CODEX_HOME || '' };
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('environment');
  await request(`/items/${story.id}/codex`, 'POST');
  const run = await wait(story.id, r => r?.status === 'review' || r?.status === 'failed');
  assert.equal(run.status, 'review');
});

test('brainstorm threads keep chat separate, finish with a summary and start a new log', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('brainstorm');
  await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { status: 'brainstorm' });
  const base = `/items/${story.id}`;
  assert.equal((await request(`${base}/codex`, 'POST', { action: 'finish_brainstorm' })).status, 409);
  const started = await request(`${base}/codex`, 'POST', { message: 'Discuss the design' });
  assert.equal(started.status, 200, JSON.stringify(started));
  const initial = await wait(story.id, r => ['needs_input', 'failed'].includes(r?.status));
  assert.equal(initial.status, 'needs_input', initial.summary);
  const threads = (await request(`${base}/brainstorms`)).body;
  assert.equal(threads.length, 1);
  const first = threads[0];
  let log = (await request(`${base}/brainstorms/${first.id}`)).body;
  assert.equal(log.closed_at, null);
  assert.ok(log.messages.some(m => m.author === 'user' && m.body === 'Discuss the design'));
  assert.ok(log.messages.some(m => m.author === 'codex'));
  const starts = async () => (await request(`${base}/activity`)).body.filter(a => a.kind === 'brainstorm_started');
  const [event] = await starts();
  assert.equal(event?.new_value, first.id);
  assert.equal(event.actor, 'codex');
  assert.equal(event.created_at, first.created_at);
  let notes = (await request(`${base}/notes`)).body;
  assert.deepEqual(notes, []);
  await request(`${base}/codex`, 'POST', { message: 'Continue the same discussion' });
  await wait(story.id, r => r?.status === 'needs_input');
  assert.equal((await request(`${base}/brainstorms`)).body.length, 1);
  assert.deepEqual(await starts(), [event]);
  assert.deepEqual((await request(`${base}/notes`)).body, []);
  assert.equal((await request(`${base}/codex`, 'POST', { action: 'finish_brainstorm' })).status, 200);
  assert.equal((await request(`${base}/codex`, 'POST', { action: 'finish_brainstorm' })).status, 409);
  await wait(story.id, r => r?.status === 'needs_input' && r?.brainstorm_finished);
  log = (await request(`${base}/brainstorms/${first.id}`)).body;
  assert.ok(log.closed_at);
  notes = (await request(`${base}/notes`)).body;
  assert.equal(notes.length, 1);
  assert.match(notes[0].body, /Brainstorm summary/);
  assert.equal((await request(`${base}/codex`, 'POST', { action: 'finish_brainstorm' })).status, 409);
  const saved = (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
  assert.equal(saved.status, 'brainstorm');
  await request(`${base}/codex`, 'POST', { message: 'A new discussion' });
  await wait(story.id, r => r?.status === 'needs_input');
  const newThreads = (await request(`${base}/brainstorms`)).body;
  assert.equal(newThreads.length, 2);
  assert.deepEqual((await starts()).map(a => a.new_value), newThreads.map(thread => thread.id));
  assert.deepEqual((await request(`${base}/brainstorms/${first.id}`)).body, log);
});

test('brainstorm transcripts survive restart and cannot be accessed through another card or account', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'devpilot-brainstorm-'));
  const { request, project, item, wait, restart } = await setup(t, join(folder, 'state.sqlite'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('brainstorm');
  await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { status: 'brainstorm' });
  const base = `/items/${story.id}`;
  await request(`${base}/codex`, 'POST', { message: 'Persist this conversation' });
  await wait(story.id, r => r?.status === 'needs_input');
  const thread = (await request(`${base}/brainstorms`)).body[0];
  const before = (await request(`${base}/brainstorms/${thread.id}`)).body;
  const other = await item('brainstorm');
  assert.equal((await request(`/items/${other.id}/brainstorms/${thread.id}`)).status, 404);
  await restart(db => db.prepare("insert into users select 'outsider','brainstorm-outsider',salt,password_hash from users where username='dev'").run());
  assert.deepEqual((await request(`${base}/brainstorms/${thread.id}`)).body, before);
  await request(`${base}/codex`, 'POST', { message: 'Resume the saved discussion' });
  await wait(story.id, r => r?.status === 'needs_input');
  assert.equal((await request(`${base}/brainstorms`)).body.length, 1);
  await request('/auth/logout', 'POST', {});
  assert.equal((await request('/auth/login', 'POST', { username: 'brainstorm-outsider', password: 'dev' })).status, 200);
  assert.equal((await request(`${base}/brainstorms/${thread.id}`)).status, 404);
});

test('implementation receives open and closed brainstorm decisions across promotion, continuation and restart', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'devpilot-handoff-'));
  const { request, project, item, wait, restart } = await setup(t, join(folder, 'state.sqlite'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('brainstorm');
  const base = `/items/${story.id}`;
  await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { status: 'brainstorm' });
  await request(`${base}/codex`, 'POST', { message: 'Keep the checklist and rework it.' });
  await wait(story.id, r => r?.status === 'needs_input');
  await request(`${base}/codex`, 'POST', { action: 'finish_brainstorm' });
  await wait(story.id, r => !!r?.brainstorm_finished);
  await request(`${base}/codex`, 'POST', { message: 'Both of us can check verified criteria.' });
  await wait(story.id, r => r?.status === 'needs_input');
  const other = await item('brainstorm');
  await request(`/projects/${project.id}/items/${other.id}`, 'PATCH', { status: 'brainstorm' });
  await request(`/items/${other.id}/codex`, 'POST', { message: 'Unrelated private discussion' });
  await wait(other.id, r => r?.status === 'needs_input');
  await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { title: 'remove Acceptance checklist', description: 'MODE:handoff' });
  // Explicit implementation while still in Brainstorm, then resume after restart.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt === 1) await restart();
    if (attempt === 2) {
      await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { status: 'todo' });
      await restart(db => db.prepare('update codex_runs set thread_id=null where item_id=?').run(story.id));
    }
    assert.equal((await request(`${base}/codex`, 'POST', attempt === 0 ? { mode: 'implementation' } : {})).status, 200);
    const result = await wait(story.id, r => ['review', 'failed'].includes(r?.status));
    assert.equal(result.status, 'review', result.summary);
  }
});

test('failed or malformed finish keeps the brainstorm open without a summary note', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const failure of ['finishfail', 'finishmalformed']) {
    const story = await item(failure);
    await request(`/projects/${project.id}/items/${story.id}`, 'PATCH', { status: 'brainstorm' });
    const base = `/items/${story.id}`;
    await request(`${base}/codex`, 'POST');
    await wait(story.id, r => r?.status === 'needs_input');
    await request(`${base}/codex`, 'POST', { action: 'finish_brainstorm' });
    const result = await wait(story.id, r => ['needs_input', 'failed'].includes(r?.status));
    assert.equal(result.brainstorm_finished, 0);
    assert.equal((await request(`${base}/brainstorms`)).body[0].closed_at, null);
    assert.deepEqual((await request(`${base}/notes`)).body, []);
  }
});

test('Codex persists shared checklist progress and evidence without accepting the card', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('checklist');
  await request(`/items/${story.id}/codex`, 'POST');
  const pending = await wait(story.id, r => r?.pending?.length);
  const saved = async () => (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
  assert.equal((await saved()).acceptance_criteria.length, 3);
  assert.equal((await saved()).status, 'in_progress');
  await request(`/items/${story.id}/codex/reply`, 'POST', { request_id: pending.pending[0].id, answers: { continue: 'Yes' } });
  await wait(story.id, r => r?.status === 'review');
  const result = await saved();
  assert.equal(result.status, 'testing');
  assert.deepEqual(result.acceptance_criteria.map(e => e.completed), [false, true, false]);
  const notes = (await request(`/items/${story.id}/notes`)).body;
  assert.ok(notes.some(n => n.author === 'codex' && n.body.includes('Backend validation regression passed.')));
});

test('checklist updates preserve concurrent user edits and ignore Brainstorm output', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  for (const mode of ['checklist', 'checklistbrainstorm']) {
    const story = await item(mode);
    const path = `/projects/${project.id}/items/${story.id}`;
    if (mode === 'checklistbrainstorm') await request(path, 'PATCH', { status: 'ideas' });
    await request(`/items/${story.id}/codex`, 'POST');
    const pending = await wait(story.id, r => r?.pending?.length);
    const custom = [{ text: 'User verified behavior', completed: true }];
    if (mode === 'checklist') await request(path, 'PATCH', { acceptance_criteria: custom });
    await request(`/items/${story.id}/codex/reply`, 'POST', { request_id: pending.pending[0].id, answers: { continue: 'Yes' } });
    await wait(story.id, r => ['review', 'needs_input'].includes(r?.status));
    const result = (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
    assert.deepEqual(result.acceptance_criteria, mode === 'checklist' ? custom.map(entry => ({ ...entry, checked_by: 'user' })) : story.acceptance_criteria);
    assert.equal(result.status, mode === 'checklist' ? 'testing' : 'brainstorm');
  }
});

test('a fully verified Codex checklist still requires user acceptance', async t => {
  const { request, project, item, wait } = await setup(t);
  await request(`/projects/${project.id}/codex`, 'PUT', { cwd });
  const story = await item('checklistall');
  await request(`/items/${story.id}/codex`, 'POST');
  const pending = await wait(story.id, r => r?.pending?.length);
  assert.equal((await request(`/items/${story.id}/codex/reply`, 'POST', {
    request_id: pending.pending[0].id, answers: { continue: 'Yes' },
  })).status, 200);
  await wait(story.id, r => r?.status === 'review');
  const result = (await request(`/projects/${project.id}/items`)).body.find(i => i.id === story.id);
  assert.ok(result.acceptance_criteria.length && result.acceptance_criteria.every(c => c.completed));
  assert.equal(result.status, 'testing');
  assert.equal(result.next_actor, 'user');
});


for (const mode of ['conflictquestion', 'conflictunresolved', 'conflictunstaged', 'conflictfailed']) {
  test('conflict recovery stops without preparing: ' + mode, async t => {
    const { request, project, item, wait } = await setup(t);
    await request('/projects/' + project.id + '/codex', 'PUT', { cwd });
    const story = await item(mode), base = '/items/' + story.id + '/codex';
    await request(base, 'POST');
    const run = await wait(story.id, r => r?.status === 'review');
    const file = 'conflict-' + story.id + '.txt';
    await writeFile(join(run.cwd, file), 'card');
    await writeFile(join(cwd, file), 'target'); git('add', file); git('commit', '-m', 'target');
    git('update-ref', integrationRef(project.id), 'HEAD');
    assert.equal((await request(base + '/prepare', 'POST', {})).status, 409);
    await request(base + '/manual', 'POST', {});
    assert.equal((await request(base, 'POST', { action: 'resolve_conflicts' })).status, 409);
    await request(base + '/managed', 'POST', {});
    const head = git('rev-parse', 'HEAD');
    assert.equal((await request(base, 'POST', { action: 'resolve_conflicts' })).status, 200);
    const stopped = await wait(story.id, r => r?.status === 'needs_input');
    assert.equal(stopped.worktree.status, 'working');
    assert.equal(stopped.worktree.review_head, null);
    assert.equal(git('rev-parse', 'HEAD'), head);
  });
}


test('active recovery rejects duplicate starts and interruption never prepares', async t => {
  const { request, project, item, wait } = await setup(t);
  await request('/projects/' + project.id + '/codex', 'PUT', { cwd });
  const story = await item('conflicthold'), base = '/items/' + story.id + '/codex';
  await request(base, 'POST'); const run = await wait(story.id, r => r?.status === 'review');
  const file = 'conflict-' + story.id + '.txt';
  await writeFile(join(run.cwd, file), 'card');
  await writeFile(join(cwd, file), 'target'); git('add', file); git('commit', '-m', 'target');
  git('update-ref', integrationRef(project.id), 'HEAD');
  await request(base + '/prepare', 'POST', {});
  await request(base, 'POST', { action: 'resolve_conflicts' });
  await wait(story.id, r => r?.status === 'waiting');
  assert.equal((await request(base, 'POST', { action: 'resolve_conflicts' })).status, 409);
  await request(base + '/stop', 'POST', {});
  const stopped = await wait(story.id, r => r?.status === 'interrupted');
  assert.equal(stopped.worktree.status, 'working');
  assert.equal(stopped.worktree.review_head, null);
  const notes = (await request('/items/' + story.id + '/notes')).body;
  assert.equal(notes.filter(n => n.body.startsWith('Conflict recovery backup:')).length, 1);
});


test('superseded recovery failure cannot hand a newer active run back to the user', async t => {
  const db = new DatabaseSync(':memory:');
  for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort())
    db.exec(await readFile(new URL('./migrations/' + name, import.meta.url), 'utf8'));
  db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
  const workspace = new Workspace(db), runs = new CodexRuns(db, workspace, command);
  t.after(async () => { runs.live.clear(); await runs.close(); db.close(); });
  const project = seedBoard(workspace, 'owner', 'Project');
  const story = workspace.saveItem('owner', project.id, { title: 'Story', description: '', type: 'task', priority: 'medium', status: 'in_progress', next_actor: 'codex' });
  const card = runs.ensureWorktree('owner', story, cwd);
  const insert = (id, status) => db.prepare('insert into codex_runs(id,item_id,project_id,cwd,status,created_at,updated_at) values(?,?,?,?,?,?,?)')
    .run(id, story.id, project.id, card.path, status, 'now', 'now');
  insert('old', 'running');
  const run = { id: 'old', userId: 'owner', itemId: story.id, projectId: project.id, cwd: card.path,
    mode: 'implementation', validSummary: true, resolvingConflicts: true, done: false, resolveFinished() {}, rpc: { close: () => Promise.resolve() } };
  runs.live.set('old', run);
  assert.equal(runs.state('owner', story.id).conflict_recovery_pending, true);
  runs.releaseFinished = async () => {
    insert('new', 'running');
    runs.live.set('new', { itemId: story.id, done: false });
    runs.handoff('owner', story.id, 'codex', 'in_progress');
  };
  runs.finish(run, 'review', 'Checked compatible resolution.');
  assert.equal(runs.state('owner', story.id).conflict_recovery_pending, true);
  for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(workspace.item(story.id, 'owner').next_actor, 'codex');
  assert.equal(runs.state('owner', story.id).id, 'new');
  assert.equal(runs.state('owner', story.id).conflict_recovery_pending, false);
  assert.equal(db.prepare('select status from codex_runs where id=?').get('old').status, 'review');
});

test('legacy plain folder retries without a choice and never ignores broken Git metadata', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dp-auto-'));
  const root = await mkdtemp(join(dir, 'project-'));
  const { request, project, item, wait } = await setup(t, join(dir, 'db.sqlite'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const config = '/projects/' + project.id + '/codex';
  const cwd = (await request(config, 'PUT', { cwd: root })).body.cwd;
  const story = await item('directedit');
  const path = '/items/' + story.id + '/codex';
  await writeFile(join(root, '.git'), 'broken metadata');
  assert.equal((await request(config)).body.repository_mode, 'git');
  assert.equal((await request(config + '/repository', 'PUT', { cwd, mode: 'direct', status: 'none' })).status, 409);
  assert.equal((await request(path, 'POST', {})).status, 409);
  await rm(join(root, '.git'));
  assert.equal((await request(config)).body.repository_mode, 'direct');
  assert.equal((await request(path, 'POST', {})).body.workspace_mode, 'direct');
  await wait(story.id, r => r?.status === 'review');
  assert.equal(await readFile(join(root, 'example.txt'), 'utf8'), 'edited');
  assert.equal((await request(config + '/repository')).body.saved, false);
});

test('repository choice supports direct builds, backups, exclusion and continuation across restarts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dp-no-git-'));
  const root = await mkdtemp(join(dir, 'project-'));
  const { request, project, item, wait, restart } = await setup(t, join(dir, 'db.sqlite'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const config = '/projects/' + project.id + '/codex';
  const repo = config + '/repository';
  const saved = (await request(config, 'PUT', { cwd: root })).body.cwd;
  await writeFile(join(root, 'example.txt'), 'original');
  assert.equal((await request(repo)).body.status, 'none');
  assert.equal((await request(repo, 'PUT', { mode: 'git', cwd: saved, status: 'none' })).status, 409);
  assert.equal((await request(repo, 'PUT', { mode: 'direct', cwd: saved })).status, 200);
  const first = await item('directedit'), second = await item('question');
  const path = '/items/' + first.id + '/codex';
  const start = await request(path, 'POST', { mode: 'implementation' });
  assert.equal(start.body.workspace_mode, 'direct');
  assert.equal(start.body.worktree, null);
  assert.equal(start.body.cwd, saved);
  assert.equal((await request('/items/' + second.id + '/codex', 'POST', {})).status, 409);
  await wait(first.id, r => r?.status === 'review');
  const [backup] = await readdir(join(dir, 'project-backups'));
  assert.equal(await readFile(join(dir, 'project-backups', backup, 'example.txt'), 'utf8'), 'original');
  assert.equal(await readFile(join(root, 'example.txt'), 'utf8'), 'edited');
  await restart();
  assert.equal((await request(repo)).body.mode, 'direct');
  assert.equal((await request(path, 'POST', { message: 'Please continue.' })).status, 200);
  await wait(first.id, r => r?.status === 'review');
  assert.equal(await readFile(join(root, 'example.txt'), 'utf8'), 'continued');
  assert.deepEqual(await readdir(root), ['example.txt']);
});

test('repository setup creates an empty local baseline and preserves existing Git history', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dp-init-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { request, project, item, wait } = await setup(t);
  const config = '/projects/' + project.id + '/codex';
  const repo = config + '/repository';
  const saved = (await request(config, 'PUT', { cwd: root })).body.cwd;
  const choose = status => request(repo, 'PUT', { mode: 'git', cwd: saved, status });
  const result = await choose('none');
  assert.equal(result.body.status, 'ready', JSON.stringify(result.body));
  const read = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const head = read('rev-parse', 'HEAD');
  assert.equal(read('ls-tree', 'HEAD'), '');
  assert.equal((await choose('ready')).status, 200);
  assert.equal(read('rev-parse', 'HEAD'), head);
  const story = await item('modelselection');
  const start = await request('/items/' + story.id + '/codex', 'POST', {});
  assert.equal(start.body.workspace_mode, 'worktree', JSON.stringify(start.body));
  await wait(story.id, r => r?.status === 'review');
});

test('existing files stay untouched during explicit Git setup and the same story can retry directly', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dp-retry-'));
  const root = await mkdtemp(join(dir, 'files-'));
  const { request, project, item, wait } = await setup(t, join(dir, 'db.sqlite'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const config = '/projects/' + project.id + '/codex';
  const repo = config + '/repository';
  const saved = (await request(config, 'PUT', { cwd: root })).body.cwd;
  await writeFile(join(root, 'keep.txt'), 'unchanged');
  const stale = await request(repo, 'PUT', { mode: 'git', cwd: dir, status: 'none', initializeOnly: true });
  assert.equal(stale.status, 409);
  const init = await request(repo, 'PUT', { mode: 'git', cwd: saved, status: 'none', initializeOnly: true });
  assert.equal(init.body.status, 'empty', JSON.stringify(init.body));
  const read = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  assert.equal(read('ls-files'), '');
  assert.equal(read('rev-list', '--all'), '');
  const first = await item('directedit');
  const path = '/items/' + first.id + '/codex';
  assert.equal((await request(path, 'POST', { mode: 'implementation' })).status, 409);
  assert.equal((await request(repo, 'PUT', { mode: 'direct', cwd: saved })).status, 200);
  assert.equal((await request(path, 'POST', { mode: 'implementation' })).body.workspace_mode, 'direct');
  await wait(first.id, r => r?.status === 'review');
  assert.equal(await readFile(join(root, 'keep.txt'), 'utf8'), 'unchanged');
  assert.equal(read('ls-files'), '');
  assert.equal(read('rev-list', '--all'), '');
});

test('direct folder lock spans projects and a failed backup prevents editing', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dp-lock-'));
  const root = await mkdtemp(join(dir, 'files-'));
  const { request, project, item, wait } = await setup(t, join(dir, 'db.sqlite'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const other = (await request('/projects', 'POST', { name: 'Same folder' })).body;
  await connectBoard(request, other);
  const config = id => '/projects/' + id + '/codex';
  for (const id of [project.id, other.id]) await request(config(id), 'PUT', { cwd: root });
  const first = await item('question');
  const second = (await request('/projects/' + other.id + '/items', 'POST', { title: 'Second', description: 'MODE:directedit', type: 'task', priority: 'medium', status: 'todo' })).body;
  const path = id => '/items/' + id + '/codex';
  assert.equal((await request(path(first.id), 'POST', {})).body.workspace_mode, 'direct');
  await wait(first.id, r => r?.status === 'waiting');
  assert.equal((await request(path(second.id), 'POST', {})).status, 409);
  assert.equal((await request(path(first.id) + '/stop', 'POST', {})).status, 200);
  assert.equal((await request(config(other.id), 'PUT', { cwd: dir })).status, 200);
  await request(path(second.id), 'POST', {});
  const failed = await wait(second.id, r => r?.status === 'failed');
  assert.match(failed.summary, /backup/i);
  await assert.rejects(readFile(join(dir, 'example.txt')), { code: 'ENOENT' });
});
