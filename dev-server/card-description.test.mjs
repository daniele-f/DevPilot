import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile } from 'node:fs/promises';
import { Workspace } from './workspace.mjs';
import { CodexRuns } from './codex-runs.mjs';

async function setup(t, automaticRewriting = true) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort())
    db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
  db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
  const workspace = new Workspace(db), runs = new CodexRuns(db, workspace);
  const project = workspace.createProject('owner', 'Project');
  if (automaticRewriting) runs.textSettings('owner', project.id, { automatic_rewriting: true, description_additions_only: false, require_approval: false });
  const item = workspace.saveItem('owner', project.id, { title: 'Description', description: 'Keep CSV export.', type: 'task', priority: 'medium', status: 'in_progress' });
  const run = { userId: 'owner', itemId: item.id, cardSnapshot: { title: item.title, description: item.description, type: item.type } };
  return { workspace, runs, run, project, saved: () => workspace.item(item.id, 'owner') };
}

test('rewrite sub-options default off and append-only permits type changes while protecting text', async t => {
  const { runs, run, project, saved } = await setup(t);
  assert.equal(runs.textSettings('owner', project.id).description_additions_only, false);
  runs.textSettings('owner', project.id, { automatic_rewriting: true, description_additions_only: true });
  runs.applyCardUpdate(run, { title: 'Changed', description: 'Replacement', type: 'feature' });
  assert.equal(saved().description, 'Keep CSV export.');
  assert.equal(saved().type, 'task');
  runs.applyCardUpdate(run, { title: 'Changed', description: 'Keep CSV export.\n\nMore scope.', type: 'feature' });
  assert.equal(saved().title, 'Description');
  assert.equal(saved().type, 'feature');
  assert.equal(saved().description, 'Keep CSV export.\n\nMore scope.');
  runs.applyCardUpdate(run, { title: 'Description', description: saved().description, type: 'bug' });
  assert.equal(saved().type, 'bug');
});

test('append-only retains leading/trailing whitespace and no-op descriptions exactly', async t => {
  const { runs, run, workspace, project, saved } = await setup(t);
  const original = '  Keep CSV export.\n  ';
  workspace.saveItem('owner', project.id, { description: original }, run.itemId);
  run.cardSnapshot.description = original;
  runs.textSettings('owner', project.id, { automatic_rewriting: true, description_additions_only: true });
  runs.applyCardUpdate(run, { title: 'Changed', description: original, type: 'feature' });
  assert.equal(saved().description, original);
  runs.applyCardUpdate(run, { title: 'Changed', description: original + '\nMore.  ', type: 'feature' });
  assert.equal(saved().description, original + '\nMore.  ');
});

test('proposals survive manager recreation, preserve unrelated changes, and enforce access and card state', async t => {
  const { runs, run, workspace, project, saved } = await setup(t);
  runs.textSettings('owner', project.id, { automatic_rewriting: true, require_approval: true, description_additions_only: true });
  runs.applyCardUpdate(run, { title: 'Ignored', description: 'Keep CSV export. More.', type: 'feature' });
  const restored = new CodexRuns(workspace.db, workspace);
  const proposal = restored.cardRewrite('owner', run.itemId);
  assert.equal(proposal.after.title, 'Description');
  assert.equal(proposal.before.type, 'task');
  assert.equal(proposal.after.type, 'feature');
  assert.equal(saved().type, 'task');
  assert.throws(() => restored.cardRewrite('stranger', run.itemId), /not found/i);
  assert.throws(() => restored.cardRewrite('stranger', run.itemId, { id: proposal.id, decision: 'approve' }), /not found/i);
  runs.textSettings('owner', project.id, { automatic_rewriting: false });
  assert.throws(() => restored.cardRewrite('owner', run.itemId, { id: proposal.id, decision: 'approve' }), /disabled/i);
  runs.textSettings('owner', project.id, { automatic_rewriting: true });
  workspace.saveItem('owner', project.id, { status: 'done' }, run.itemId);
  assert.throws(() => restored.cardRewrite('owner', run.itemId, { id: proposal.id, decision: 'approve' }), /reopen/i);
  workspace.saveItem('owner', project.id, { status: 'testing', priority: 'high' }, run.itemId);
  assert.equal(restored.cardRewrite('owner', run.itemId).stale, false);
  restored.cardRewrite('owner', run.itemId, { id: proposal.id, decision: 'approve' });
  assert.equal(saved().priority, 'high');
  assert.equal(saved().status, 'testing');
  assert.equal(saved().type, 'feature');
  assert.equal(saved().description, 'Keep CSV export. More.');
  assert.equal(workspace.activity('owner', run.itemId).findLast(e => e.field === 'description').actor, 'codex');
});

test('approval stages durable before/after, rejects, and approves only the latest proposal', async t => {
  const { runs, run, project, saved } = await setup(t);
  runs.textSettings('owner', project.id, { automatic_rewriting: true, require_approval: true });
  const update = { title: 'Proposal', description: 'Revised scope.', type: 'feature' };
  runs.applyCardUpdate(run, update);
  assert.equal(saved().title, 'Description');
  const proposal = runs.cardRewrite('owner', run.itemId);
  assert.equal(proposal.before.title, 'Description');
  assert.equal(proposal.after.title, 'Proposal');
  runs.applyCardUpdate(run, { ...update, title: 'New proposal' });
  assert.throws(() => runs.cardRewrite('owner', run.itemId, { id: proposal.id, decision: 'approve' }), /changed|latest/i);
  let latest = runs.cardRewrite('owner', run.itemId);
  runs.cardRewrite('owner', run.itemId, { id: latest.id, decision: 'reject' });
  assert.equal(runs.cardRewrite('owner', run.itemId), null);
  assert.equal(saved().title, 'Description');
  runs.applyCardUpdate(run, update);
  latest = runs.cardRewrite('owner', run.itemId);
  runs.cardRewrite('owner', run.itemId, { id: latest.id, decision: 'approve' });
  assert.equal(saved().title, 'Proposal');
  assert.equal(runs.cardRewrite('owner', run.itemId), null);
});

test('approval blocks concurrent text edits and enforces current append-only settings', async t => {
  const { runs, run, workspace, project, saved } = await setup(t);
  runs.textSettings('owner', project.id, { automatic_rewriting: true, require_approval: true });
  runs.applyCardUpdate(run, { title: 'Proposal', description: 'Replacement', type: 'feature' });
  let proposal = runs.cardRewrite('owner', run.itemId);
  runs.textSettings('owner', project.id, { automatic_rewriting: true, description_additions_only: true });
  assert.throws(() => runs.cardRewrite('owner', run.itemId, { id: proposal.id, decision: 'approve' }), /append|addition/i);
  runs.cardRewrite('owner', run.itemId, { id: proposal.id, decision: 'reject' });
  runs.applyCardUpdate(run, { title: 'Description', description: 'Keep CSV export. More.', type: 'task' });
  proposal = runs.cardRewrite('owner', run.itemId);
  workspace.saveItem('owner', project.id, { title: 'User title' }, run.itemId);
  assert.equal(runs.cardRewrite('owner', run.itemId).stale, true);
  assert.throws(() => runs.cardRewrite('owner', run.itemId, { id: proposal.id, decision: 'approve' }), /changed|outdated/i);
  assert.equal(saved().description, 'Keep CSV export.');
});

test('card updates record Codex before/after history and repeated values are no-ops', async t => {
  const { workspace, runs, run, saved } = await setup(t);
  const update = { title: 'Improve card descriptions', description: 'Keep CSV export. Improve descriptions automatically.', type: 'feature' };
  runs.applyCardUpdate(run, update);
  assert.equal(saved().title, update.title);
  assert.equal(saved().description, update.description);
  assert.equal(saved().type, 'feature');
  const typeEdits = () => workspace.activity('owner', run.itemId, 'codex').filter(e => e.actor === 'codex' && e.field === 'type');
  assert.equal(typeEdits().length, 1);
  assert.equal(typeEdits()[0].old_value, 'task');
  assert.equal(typeEdits()[0].new_value, 'feature');
  const edits = () => workspace.activity('owner', run.itemId, 'codex').filter(e => e.actor === 'codex' && ['title', 'description'].includes(e.field));
  assert.equal(edits().length, 2);
  assert.equal(edits().find(e => e.field === 'description').old_value, 'Keep CSV export.');
  assert.equal(edits().find(e => e.field === 'description').new_value, update.description);
  runs.applyCardUpdate(run, update);
  assert.equal(edits().length, 2);
  assert.equal(typeEdits().length, 1);
});

test('type updates validate values and preserve concurrent user edits and legacy messages', async t => {
  const { workspace, runs, run, project, saved } = await setup(t);
  for (const type of ['unknown', '', null, 1]) {
    runs.applyCardUpdate(run, { title: 'Invalid replacement', description: 'Invalid replacement', type });
    assert.equal(saved().title, 'Description');
    assert.equal(saved().type, 'task');
  }
  runs.applyCardUpdate(run, { title: 'Legacy update', description: 'Keep CSV export.' });
  assert.equal(saved().type, 'task');
  workspace.saveItem('owner', project.id, { type: 'bug' }, run.itemId);
  runs.applyCardUpdate(run, { title: 'New scope', description: 'Keep CSV export.', type: 'feature' });
  assert.equal(saved().type, 'bug');
  assert.equal(saved().title, 'New scope');
});

for (const protectedState of ['done', 'archived']) test(`type updates leave ${protectedState} cards unchanged`, async t => {
  const { workspace, runs, run, project, saved } = await setup(t);
  if (protectedState === 'done') workspace.saveItem('owner', project.id, { status: 'done' }, run.itemId);
  else workspace.db.prepare('update items set archived_at=? where id=?').run(new Date().toISOString(), run.itemId);
  runs.applyCardUpdate(run, { title: 'Changed', description: 'Changed', type: 'feature' });
  assert.equal(saved().type, 'task');
  assert.equal(saved().title, 'Description');
});

test('card updates preserve concurrent edits and reject invalid or empty replacements', async t => {
  const { workspace, runs, run, project, saved } = await setup(t);
  workspace.saveItem('owner', project.id, { description: 'User revised scope.' }, run.itemId);
  runs.applyCardUpdate(run, { title: 'Clear title', description: 'Stale scope.' });
  assert.equal(saved().title, 'Clear title');
  assert.equal(saved().description, 'User revised scope.');
  for (const update of [{ title: '', description: 'Valid' }, { title: 'Valid', description: '' }, { title: 'x'.repeat(201), description: 'Valid' }, { title: 'Valid', description: 'x'.repeat(20001) }]) {
    runs.applyCardUpdate(run, update);
    assert.equal(saved().title, 'Clear title');
    assert.equal(saved().description, 'User revised scope.');
  }
  workspace.saveItem('owner', project.id, { status: 'done' }, run.itemId);
  runs.applyCardUpdate(run, { title: 'Do not change', description: 'Do not change' });
  assert.equal(saved().title, 'Clear title');
});

test('default-off migration preserves existing choices and defaults new rows to off', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec("pragma foreign_keys=on; create table projects(id text primary key); insert into projects values('on'),('off'),('new');");
  db.exec(await readFile(new URL('./migrations/032_automatic_text_rewriting.sql', import.meta.url), 'utf8'));
  db.exec("insert into codex_text_settings values('on',1),('off',0);");
  db.exec(await readFile(new URL('./migrations/033_text_rewriting_default_off.sql', import.meta.url), 'utf8'));
  db.exec("insert into codex_text_settings(project_id) values('new');");
  assert.equal(db.prepare("select automatic_rewriting from codex_text_settings where project_id='on'").get().automatic_rewriting, 1);
  assert.equal(db.prepare("select automatic_rewriting from codex_text_settings where project_id='off'").get().automatic_rewriting, 0);
  assert.equal(db.prepare("select automatic_rewriting from codex_text_settings where project_id='new'").get().automatic_rewriting, 0);
  db.exec("delete from projects where id='on';");
  assert.equal(db.prepare("select count(*) as count from codex_text_settings where project_id='on'").get().count, 0);
});

test('automatic rewriting defaults off, can be disabled during a run, and can be restored', async t => {
  const { runs, run, project, saved } = await setup(t, false);
  assert.deepEqual(runs.textSettings('owner', project.id), { automatic_rewriting: false, description_additions_only: false, require_approval: false });
  runs.applyCardUpdate(run, { title: 'Unwanted default', description: 'Unwanted default', type: 'bug' });
  assert.equal(saved().title, 'Description');
  runs.textSettings('owner', project.id, { automatic_rewriting: true, description_additions_only: false, require_approval: false });
  runs.textSettings('owner', project.id, { automatic_rewriting: false, description_additions_only: false, require_approval: false });
  runs.applyCardUpdate(run, { title: 'Unwanted title', description: 'Unwanted description', type: 'bug' });
  assert.equal(saved().title, 'Description');
  assert.equal(saved().description, 'Keep CSV export.');
  assert.equal(saved().type, 'task');
  runs.textSettings('owner', project.id, { automatic_rewriting: true, description_additions_only: false, require_approval: false });
  runs.applyCardUpdate(run, { title: 'Wanted title', description: 'Wanted description', type: 'feature' });
  assert.equal(saved().title, 'Wanted title');
});

for (const mode of ['brainstorm', 'implementation']) for (const enabled of [true, false]) test(`${mode} ${enabled ? 'applies' : 'blocks'} card updates from progress and final messages`, async t => {
  const { runs, run, project, saved } = await setup(t);
  runs.textSettings('owner', project.id, { automatic_rewriting: enabled });
  run.mode = mode;
  run.final = '';
  let finished;
  runs.finish = (...args) => { finished = args; };
  const message = (phase, value) => runs.event(run, { method: 'item/completed', params: {
    item: { type: 'agentMessage', phase, text: JSON.stringify(value) },
  } });
  message('commentary', { card_update: { title: 'Confirmed scope', description: 'Keep CSV export. Confirmed scope.', type: 'feature' } });
  assert.equal(saved().title, enabled ? 'Confirmed scope' : 'Description');
  assert.equal(saved().type, enabled ? 'feature' : 'task');
  message('final_answer', { outcome: 'needs_input', summary: 'Requirements confirmed.', card_update: {
    title: 'Final scope', description: 'Keep CSV export. Final confirmed scope.', type: 'bug',
  } });
  runs.event(run, { method: 'turn/completed', params: { turn: { status: 'completed' } } });
  assert.equal(saved().title, enabled ? 'Final scope' : 'Description');
  assert.equal(saved().description, enabled ? 'Keep CSV export. Final confirmed scope.' : 'Keep CSV export.');
  assert.equal(saved().type, enabled ? 'bug' : 'task');
  assert.equal(finished[1], 'needs_input');
});
