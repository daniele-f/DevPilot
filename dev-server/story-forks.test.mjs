import { seedBoard, connectBoard } from './fixtures/connected-board.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Workspace } from './workspace.mjs';
import { CodexRuns } from './codex-runs.mjs';
import { startLocalServer } from './server.mjs';
import { randomUUID } from 'node:crypto';

function setup(t) {
  const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(new URL('./migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort())
    db.exec(readFileSync(new URL(`./migrations/${file}`, import.meta.url), 'utf8'));
  db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
  const root = mkdtempSync(join(tmpdir(), 'dp-forks-'));
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@local.invalid');
  writeFileSync(join(root, 'base.txt'), 'base'); git('add', '.'); git('commit', '-m', 'base');
  const workspace = new Workspace(db), runs = new CodexRuns(db, workspace, ['unused']);
  const project = seedBoard(workspace, 'owner', 'Project');
  const source = workspace.saveItem('owner', project.id, { title: 'Source', description: 'Description', type: 'feature', priority: 'high', status: 'testing', acceptance_criteria: [{ text: 'Works', completed: true }] });
  const card = runs.ensureWorktree('owner', source, root);
  workspace.addNote('owner', source.id, 'Source-only note');
  return { db, runs, workspace, source, card, root, git };
}

test('fork creates fresh story records, resets criteria and persists source relationship and workspace', t => {
  const { runs, workspace, source, card, db } = setup(t);
  const fork = runs.fork('owner', source.id, { title: 'Alternate path', description: 'Edited description', include_uncommitted: false });
  assert.equal(fork.title, 'Alternate path'); assert.equal(fork.description, 'Edited description');
  assert.equal(fork.status, 'todo'); assert.equal(fork.next_actor, 'user');
  assert.equal(fork.forked_from_id, source.id); assert.equal(fork.forked_from_number, source.card_number);
  assert.deepEqual(fork.acceptance_criteria, [{ text: 'Works', completed: false }]);
  assert.equal(db.prepare('select count(*) n from notes where item_id=?').get(fork.id).n, 0);
  assert.equal(workspace.activity('owner', fork.id).filter(a => a.kind === 'created').length, 1);
  assert.notEqual(runs.state('owner', fork.id).worktree.path, card.path);
  assert.equal(workspace.item(source.id, 'owner').title, source.title);
});

test('fork validates snapshot choice types, ownership, worktree and active writers without creating cards', t => {
  const { runs, source, db } = setup(t);
  assert.throws(() => runs.fork('owner', source.id, { include_uncommitted: 'yes' }), /choose|choice/i);
  assert.throws(() => runs.fork('other', source.id, { include_uncommitted: false }), /not found/i);
  runs.live.set('active', { itemId: source.id });
  assert.throws(() => runs.fork('owner', source.id, { include_uncommitted: true }), /stop/i);
  runs.live.clear();
  assert.equal(db.prepare('select count(*) n from items').get().n, 1);
});

test('fork defaults and automatic snapshots follow progress since branch creation', t => {
  const { runs, source, card, db } = setup(t);
  const run = (...args) => execFileSync('git', args, { cwd: card.path, encoding: 'utf8', windowsHide: true }).trim();
  const options = () => runs.forkOptions('owner', source.id);
  assert.equal(options().title, 'Fork of: Source');
  assert.equal(options().description, `This is a fork of #${source.card_number}\n\nDescription`);
  assert.equal(db.prepare('select creation_head from codex_worktrees where item_id=?').get(source.id).creation_head, run('rev-parse', 'HEAD'));
  writeFileSync(join(card.path, 'unfinished.txt'), 'unfinished');
  assert.equal(options().ask, false); assert.equal(options().include_uncommitted, true);
  const initialFork = runs.fork('owner', source.id, { include_uncommitted: false });
  assert.equal(initialFork.title, 'Fork of: Source'); assert.equal(initialFork.description, options().description);
  assert.equal(readFileSync(join(runs.worktree('owner', initialFork.id).path, 'unfinished.txt'), 'utf8'), 'unfinished');
  run('add', '.'); run('commit', '-m', 'committed progress');
  const clean = options();
  assert.equal(clean.has_commits, true); assert.equal(clean.ask, false); assert.equal(clean.include_uncommitted, false);
  const cleanFork = runs.fork('owner', source.id, {});
  assert.equal(readFileSync(join(runs.worktree('owner', cleanFork.id).path, 'unfinished.txt'), 'utf8'), 'unfinished');
  writeFileSync(join(card.path, 'unfinished.txt'), 'new edits');
  assert.equal(options().ask, true); assert.equal(options().include_uncommitted, true);
  assert.throws(() => runs.fork('owner', source.id, { expected_head: clean.source_head, expected_has_uncommitted: clean.has_uncommitted }), /changed|reload/i);
  const included = runs.fork('owner', source.id, {}), excluded = runs.fork('owner', source.id, { include_uncommitted: false });
  assert.equal(readFileSync(join(runs.worktree('owner', included.id).path, 'unfinished.txt'), 'utf8'), 'new edits');
  assert.equal(readFileSync(join(runs.worktree('owner', excluded.id).path, 'unfinished.txt'), 'utf8'), 'unfinished');
  assert.equal(readFileSync(join(card.path, 'unfinished.txt'), 'utf8'), 'new edits');
  db.prepare('update codex_worktrees set creation_head=null where item_id=?').run(source.id);
  const recovered = options();
  assert.equal(recovered.has_commits, true);
  assert.ok(db.prepare('select creation_head from codex_worktrees where item_id=?').get(source.id).creation_head);
});

test('fork owns copied content images independently of source cards and notes', t => {
  const { runs, workspace, source, db } = setup(t);
  const cardImage = randomUUID(), noteImage = randomUUID();
  const note = workspace.addNote('owner', source.id, 'Image note');
  db.prepare('insert into card_images values(?,?,?,?,?,?)').run(cardImage, source.project_id, source.id, 'Card image', 'image/png', Buffer.from('card'));
  db.prepare('insert into note_images values(?,?,?,?)').run(noteImage, note.id, 'image/png', Buffer.from('note'));
  workspace.saveItem('owner', source.project_id, {
    description: `![card](/api/note-images/${cardImage}) ![external](https://example.test/image.png)`,
    acceptance_criteria: [{ text: `![note](/api/note-images/${noteImage}) ![again](/api/note-images/${cardImage})`, completed: true }],
  }, source.id);
  const fork = runs.fork('owner', source.id, { include_uncommitted: false });
  const descriptionId = fork.description.match(/\/api\/note-images\/([a-f0-9-]+)/)[1];
  const criterionId = fork.acceptance_criteria[0].text.match(/\/api\/note-images\/([a-f0-9-]+)/)[1];
  assert.notEqual(descriptionId, cardImage); assert.notEqual(criterionId, noteImage);
  assert.ok(fork.acceptance_criteria[0].text.includes(descriptionId), 'duplicate references reuse a copied image');
  assert.ok(fork.description.includes('https://example.test/image.png'));
  workspace.archiveItem('owner', source.id, true); workspace.deleteItem('owner', source.id);
  assert.equal(workspace.noteImage('owner', descriptionId).item_id, fork.id);
  assert.deepEqual(workspace.noteImage('owner', descriptionId).data, new Uint8Array(Buffer.from('card')));
  assert.equal(workspace.noteImage('owner', criterionId).item_id, fork.id);
  assert.equal(workspace.notes('owner', fork.id).length, 0);
});

test('changing a fork destination invalidates preparation and rejects active destination writers', async t => {
  const { runs, source, card, db } = setup(t);
  const fork = runs.fork('owner', source.id, { include_uncommitted: false });
  await runs.integrate('owner', fork.id, 'destination', { destination: 'source' });
  let tree = runs.worktree('owner', fork.id);
  assert.equal(tree.target_path, card.path); assert.equal(tree.target_branch, card.branch);
  db.prepare("update codex_worktrees set status='prepared',review_head='old',review_base='old' where item_id=?").run(fork.id);
  await runs.integrate('owner', fork.id, 'destination', { destination: 'project' });
  tree = runs.worktree('owner', fork.id);
  assert.equal(tree.target_branch, 'main'); assert.equal(tree.review_head, null); assert.equal(tree.status, 'working');
  runs.live.set('active', { itemId: source.id });
  await assert.rejects(runs.integrate('owner', fork.id, 'destination', { destination: 'source' }), /stop/i);
  runs.live.clear();
});

test('failed forks roll back records and source deletion preserves lineage but requires a new destination', async t => {
  const { runs, workspace, source, db } = setup(t);
  const originalFork = runs.worktrees.fork.bind(runs.worktrees);
  runs.worktrees.fork = () => { throw new Error('Cannot snapshot source'); };
  assert.throws(() => runs.fork('owner', source.id, { include_uncommitted: true }), /Cannot snapshot/);
  assert.equal(db.prepare('select count(*) n from items').get().n, 1);
  runs.worktrees.fork = originalFork;
  const fork = runs.fork('owner', source.id, { include_uncommitted: false });
  await runs.integrate('owner', fork.id, 'destination', { destination: 'source' });
  workspace.archiveItem('owner', source.id, true); workspace.deleteItem('owner', source.id);
  assert.equal(workspace.item(fork.id, 'owner').forked_from_id, null);
  assert.equal(workspace.item(fork.id, 'owner').forked_from_number, source.card_number);
  await assert.rejects(runs.integrate('owner', fork.id, 'prepare'), /destination|deleted/i);
  await runs.integrate('owner', fork.id, 'destination', { destination: 'project' });
  assert.equal(runs.worktree('owner', fork.id).target_branch, 'main');
});

test('HTTP fork endpoint requires a session and returns a persisted independent story', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dp-fork-api-')), databasePath = join(root, 'workspace.sqlite');
  const server = await startLocalServer({ port: 0, databasePath });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  let cookie = '';
  const api = async (path, method = 'GET', value) => {
    const response = await fetch(server.url + '/api' + path, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-DevPilot-Local': '1' }, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await api('/items/unknown/fork', 'POST', { include_uncommitted: false })).status, 401);
  assert.equal((await api('/items/unknown/fork')).status, 401);
  assert.equal((await api('/items/unknown/changed-files')).status, 401);
  await api('/auth/login', 'POST', { username: 'dev', password: 'dev' });
  assert.equal((await api('/items/unknown/changed-files')).status, 404);
  const project = (await api('/projects', 'POST', { name: 'Fork API' })).body;
  await connectBoard(api, project);
  const source = (await api(`/projects/${project.id}/items`, 'POST', { title: 'Source', description: '', type: 'task', priority: 'medium', status: 'todo' })).body;
  assert.deepEqual(await api(`/items/${source.id}/changed-files`), { status: 200, body: { files: null } });
  assert.equal((await api(`/items/${source.id}/fork`, 'POST', { include_uncommitted: false })).status, 409);
  const repo = join(root, 'repo');
  const git = (...args) => execFileSync('git', args, { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-b', 'main', repo);
  writeFileSync(join(repo, 'base.txt'), 'base');
  git('-C', repo, 'add', '.'); git('-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@local.invalid', 'commit', '-m', 'base');
  const db = new DatabaseSync(databasePath);
  try {
    const workspace = new Workspace(db), owner = db.prepare('select owner_id from projects where id=?').get(project.id).owner_id;
    new CodexRuns(db, workspace, ['unused']).ensureWorktree(owner, source, repo);
  } finally { db.close(); }
  const sourceCard = (await api(`/items/${source.id}/codex`)).body.worktree;
  writeFileSync(join(sourceCard.path, 'source-only.txt'), 'source edit');
  assert.deepEqual(await api(`/items/${source.id}/changed-files`), { status: 200, body: { files: [{ path: 'source-only.txt', status: 'A' }] } });
  const diff = await api(`/items/${source.id}/changed-files?file=source-only.txt&context=full`);
  assert.equal(diff.status, 200);
  assert.match(diff.body.patch, /^\+source edit$/m);
  const options = await api(`/items/${source.id}/fork`);
  assert.equal(options.status, 200);
  assert.equal(options.body.title, 'Fork of: Source');
  assert.equal(options.body.description, `This is a fork of #${source.card_number}\n\n`);
  assert.equal(options.body.ask, false);
  const result = await api(`/items/${source.id}/fork`, 'POST', { include_uncommitted: true, title: 'API fork', expected_head: options.body.source_head,
    expected_has_uncommitted: options.body.has_uncommitted });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.forked_from_id, source.id);
  assert.equal(result.body.title, 'API fork');
  assert.equal((await api(`/items/${result.body.id}/notes`)).body.length, 0);
  assert.ok((await api(`/items/${result.body.id}/codex`)).body.worktree.path);
  assert.deepEqual(await api(`/items/${result.body.id}/changed-files`), { status: 200, body: { files: [] } });
  assert.equal((await api(`/items/${result.body.id}/changed-files?file=source-only.txt`)).status, 404);
});
