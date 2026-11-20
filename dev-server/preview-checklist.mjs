import { DatabaseSync } from 'node:sqlite';
import { Workspace, fail } from './workspace.mjs';

// The only live-data mutation exposed by the preview: a check on its source card.
export function previewChecklist(databasePath, context, userId, change) {
  if (!databasePath || !context) fail(404, 'Source checklist is unavailable outside a preview.');
  const db = new DatabaseSync(databasePath, { timeout: 5000, readOnly: change === undefined });
  try {
    const workspace = new Workspace(db);
    const read = () => {
      const source = db.prepare(`select i.id from items i join projects p on p.id=i.project_id
        where i.card_number=? and p.owner_id=?`).get(context.cardNumber, userId);
      if (!source) fail(404, 'Source story not found.');
      return workspace.item(source.id, userId);
    };
    const result = item => ({ criteria: item.acceptance_criteria, revision: JSON.stringify(item.acceptance_criteria) });
    if (change === undefined) return result(read());
    return workspace.asActor('user', () => {
      const item = read();
      if (!Number.isInteger(change.index) || change.index < 0 || change.index >= item.acceptance_criteria.length
          || typeof change.completed !== 'boolean' || typeof change.revision !== 'string')
        fail(400, 'Choose a valid checklist entry and checked state.');
      if (change.revision !== JSON.stringify(item.acceptance_criteria))
        fail(409, 'The source checklist changed. Refresh and try again.');
      const criteria = item.acceptance_criteria.map((entry, index) => index === change.index
        ? { ...entry, completed: change.completed } : entry);
      return result(workspace.writeItem(userId, item.project_id, { acceptance_criteria: criteria }, item.id));
    }, userId);
  } finally { db.close(); }
}
