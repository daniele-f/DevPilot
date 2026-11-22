import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CodexRuns } from './codex-runs.mjs';

test('checklist notes separate verification evidence with a Markdown heading and bullets', () => {
  const item = { project_id: 'project', acceptance_criteria: [] };
  const notes = [];
  const run = { userId: 'user', itemId: 'item', criteriaSnapshot: '[]' };
  const runs = {
    workspace: {
      item: () => item,
      asActor: (_actor, save) => save(),
      writeItem: (_user, _project, patch) => Object.assign(item, patch),
    },
    note: (_user, _item, body) => notes.push(body),
  };
  CodexRuns.prototype.applyChecklist.call(runs, run, [
    { text: 'Build passes', completed: true, evidence: 'Production build passed.' },
    { text: 'User checks layout', completed: false, evidence: '' },
  ]);
  assert.equal(notes[0], 'Acceptance checklist updated.\n\n**Verified by Codex**\n\n- Build passes: Production build passed.');
  assert.equal(item.acceptance_criteria[0].checked_by, 'codex');
  assert.equal(item.acceptance_criteria[1].completed, false);
  CodexRuns.prototype.applyChecklist.call(runs, run, [
    { text: 'Build passes', completed: false, evidence: '' },
  ]);
  assert.equal(notes[1], 'Acceptance checklist updated. Pending criteria guide user testing.');
});
