import { DatabaseSync } from 'node:sqlite';
import { fail } from './workspace.mjs';

// Only these display choices may be written to the live database by a preview.
export function previewPreferences(databasePath, context, userId, change) {
  if (!databasePath || !context) fail(404, 'Preview preferences are unavailable outside a preview.');
  const fields = ['checklistLeft', 'newestFirst'];
  if (change !== undefined && (!change || typeof change !== 'object' || Array.isArray(change)
      || !Object.keys(change).length
      || Object.keys(change).some(key => !fields.includes(key) || typeof change[key] !== 'boolean')))
    fail(400, 'Choose a valid checklist side or notes order.');
  const db = new DatabaseSync(databasePath, { timeout: 5000 });
  try {
    // Independent of snapshot migrations, including when the host is an older revision.
    db.exec(`create table if not exists preview_preferences (
      user_id text primary key, checklistLeft integer not null default 0,
      newestFirst integer not null default 0
    )`);
    if (change !== undefined) {
      const keys = Object.keys(change);
      db.prepare(`insert into preview_preferences(user_id,${keys.join(',')})
        values (?,${keys.map(() => '?').join(',')}) on conflict(user_id) do update set
        ${keys.map(key => `${key}=excluded.${key}`).join(',')}`)
        .run(userId, ...keys.map(key => Number(change[key])));
    }
    const saved = db.prepare('select checklistLeft,newestFirst from preview_preferences where user_id=?').get(userId);
    return { checklistLeft: !!saved?.checklistLeft, newestFirst: !!saved?.newestFirst };
  } finally { db.close(); }
}
