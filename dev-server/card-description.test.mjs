import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile } from 'node:fs/promises';
import { Workspace } from './workspace.mjs';
import { CodexRuns } from './codex-runs.mjs';

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort())
    db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
  db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
  const workspace = new Workspace(db), runs = new CodexRuns(db, workspace);
  const project = workspace.createProject('owner', 'Project');
  const item = workspace.saveItem('owner', project.id, { title: 'Description', description: 'Keep CSV export.', type: 'task', priority: 'medium', status: 'in_progress' });
  const run = { userId: 'owner', itemId: item.id, cardSnapshot: { title: item.title, description: item.description } };
  return { workspace, runs, run, project, saved: () => workspace.item(item.id, 'owner') };
}

test('card updates record Codex before/after history and repeated values are no-ops', async t => {
  const { workspace, runs, run, saved } = await setup(t);
  const update = { title: 'Improve card descriptions', description: 'Keep CSV export. Improve descriptions automatically.' };
  runs.applyCardUpdate(run, update);
  assert.equal(saved().title, update.title);
  assert.equal(saved().description, update.description);
  const edits = () => workspace.activity('owner', run.itemId, 'codex').filter(e => e.actor === 'codex' && ['title', 'description'].includes(e.field));
  assert.equal(edits().length, 2);
  assert.equal(edits().find(e => e.field === 'description').old_value, 'Keep CSV export.');
  assert.equal(edits().find(e => e.field === 'description').new_value, update.description);
  runs.applyCardUpdate(run, update);
  assert.equal(edits().length, 2);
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

for (const mode of ['brainstorm', 'implementation']) test(`${mode} applies card updates from progress and final messages`, async t => {
  const { runs, run, saved } = await setup(t);
  run.mode = mode;
  run.final = '';
  let finished;
  runs.finish = (...args) => { finished = args; };
  const message = (phase, value) => runs.event(run, { method: 'item/completed', params: {
    item: { type: 'agentMessage', phase, text: JSON.stringify(value) },
  } });
  message('commentary', { card_update: { title: 'Confirmed scope', description: 'Keep CSV export. Confirmed scope.' } });
  assert.equal(saved().title, 'Confirmed scope');
  message('final_answer', { outcome: 'needs_input', summary: 'Requirements confirmed.', card_update: {
    title: 'Final scope', description: 'Keep CSV export. Final confirmed scope.',
  } });
  runs.event(run, { method: 'turn/completed', params: { turn: { status: 'completed' } } });
  assert.equal(saved().title, 'Final scope');
  assert.equal(finished[1], 'needs_input');
});
