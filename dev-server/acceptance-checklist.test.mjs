import { seedBoard } from './fixtures/connected-board.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checklistUpdate } from './acceptance-checklist.mjs';

test('verification evidence is a Markdown list with multiline evidence kept inside each item', () => {
  const result = checklistUpdate([
    { text: 'Backend checks pass', completed: true, evidence: 'Build passed.\n\n- Static checks passed.\n- No errors.' },
    { text: 'Other result', completed: true, evidence: 'Verified independently.' },
    { text: 'User tests layout', completed: false, evidence: 'Not verified.' },
  ], []);
  assert.equal(result.evidence, '- Backend checks pass: Build passed.\n  \n  - Static checks passed.\n  - No errors.\n\n- Other result: Verified independently.');
  assert.equal(checklistUpdate([{ text: 'Pending', completed: false, evidence: '' }], []).evidence, '');
});

test('checklist updates require evidence for newly checked criteria and preserve existing checks', () => {
  const current = [{ text: 'Existing user check', completed: true }];
  const result = checklistUpdate([
    { text: 'Existing user check', completed: true, evidence: '' },
    { text: 'API rejects invalid input', completed: true, evidence: 'Backend regression test passed.' },
    { text: 'Layout works on mobile', completed: false, evidence: '' },
  ], current);
  assert.equal(result.criteria[0].completed, true);
  assert.equal(result.criteria[2].completed, false);
  assert.match(result.evidence, /API rejects invalid input: Backend regression test passed/);
  assert.throws(() => checklistUpdate([{ text: 'Unverified', completed: true, evidence: '' }], []));
});

test('invalid checklist payloads fail atomically', () => {
  for (const value of [{}, Array(51).fill({ text: 'x', completed: false, evidence: '' }),
    [{ text: '', completed: false, evidence: '' }], [{ text: 'x', completed: 'yes', evidence: '' }],
    [{ text: 'x', completed: false, evidence: '' }, { text: 'x', completed: false, evidence: '' }]]) {
    assert.throws(() => checklistUpdate(value, []));
  }
});

test('Codex checklist updates attribute new checks and preserve existing actors', () => {
  const current = [{ text: 'User', completed: true, checked_by: 'user' }, { text: 'Codex', completed: true, checked_by: 'codex' }, { text: 'Legacy', completed: true }];
  const result = checklistUpdate([
    ...current.map(entry => ({ ...entry, evidence: '' })),
    { text: 'New', completed: true, evidence: 'Backend check passed' },
  ], current).criteria;
  assert.equal(result[0].checked_by, 'user');
  assert.equal(result[1].checked_by, 'codex');
  assert.equal(result[2].checked_by, undefined);
  assert.equal(result[3].checked_by, 'codex');
  assert.equal(checklistUpdate([{ text: 'Codex', completed: false, evidence: '' }], current).criteria[0].checked_by, undefined);
  assert.equal(checklistUpdate([{ text: 'User renamed', completed: true, evidence: '' }], [current[0]]).criteria[0].checked_by, 'user');
});

test('saved checklist attribution survives reload, text edits and actor changes', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { readFile, readdir } = await import('node:fs/promises');
  const { Workspace } = await import('./workspace.mjs');
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort()) db.exec(await readFile(new URL('./migrations/' + name, import.meta.url), 'utf8'));
    db.exec("insert into users values('local-dev','dev','salt','hash')");
    const workspace = new Workspace(db);
    const project = seedBoard(workspace, 'local-dev', 'Checklist');
    let item = workspace.saveItem('local-dev', project.id, { title: 'Checks', description: '', type: 'task', priority: 'medium', status: 'testing', acceptance_criteria: [{ text: 'Result', completed: false }] });
    const save = (actor, entry) => workspace.asActor(actor, () => workspace.writeItem('local-dev', project.id, { acceptance_criteria: [entry] }, item.id));
    item = save('codex', { text: 'Result', completed: true });
    assert.equal(new (workspace.constructor)(workspace.db).item(item.id, 'local-dev').acceptance_criteria[0].checked_by, 'codex');
    item = save('user', { ...item.acceptance_criteria[0], text: 'Renamed' });
    assert.equal(item.acceptance_criteria[0].checked_by, 'codex');
    item = save('user', { ...item.acceptance_criteria[0], completed: false });
    assert.equal(item.acceptance_criteria[0].checked_by, undefined);
    item = save('user', { text: 'Renamed', completed: true });
    assert.equal(item.acceptance_criteria[0].checked_by, 'user');
    assert.equal(item.status, 'testing');
    db.prepare('update items set acceptance_criteria=? where id=?').run(JSON.stringify([{ text: 'Legacy', completed: true }]), item.id);
    item = save('codex', { text: 'Legacy', completed: true });
    assert.equal(item.acceptance_criteria[0].checked_by, undefined, 'Legacy checks remain unattributed');
    item = save('user', { text: 'Legacy edited', completed: true });
    assert.equal(item.acceptance_criteria[0].checked_by, undefined);
    save('user', { text: 'Legacy edited', completed: false });
    item = save('codex', { text: 'Legacy edited', completed: true });
    assert.equal(item.acceptance_criteria[0].checked_by, 'codex');
    assert.throws(() => save('user', { text: 'Legacy edited', completed: true, checked_by: 'system' }), /valid checklist actor/);
  } finally { db.close(); }
});

