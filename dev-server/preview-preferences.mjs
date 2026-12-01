import { DatabaseSync } from 'node:sqlite';
import { fail } from './workspace.mjs';

// Only these display choices may be written to the live database by a preview.
export function previewPreferences(databasePath, context, userId, change) {
  if (!databasePath || !context) fail(404, 'Preview preferences are unavailable outside a preview.');
  const fields = ['checklistLeft', 'newestFirst', 'checklistMinimized'];
  if (change !== undefined && (!change || typeof change !== 'object' || Array.isArray(change)
      || !Object.keys(change).length
      || Object.keys(change).some(key => key === 'checklistScrollTop'
        ? !Number.isFinite(change[key]) || change[key] < 0
        : !fields.includes(key) || typeof change[key] !== 'boolean')))
    fail(400, 'Choose a valid preview display preference.');
  const db = new DatabaseSync(databasePath, { timeout: 5000 });
  try {
    db.exec('BEGIN IMMEDIATE');
    // Independent of snapshot migrations, including when the host is an older revision.
    db.exec(`create table if not exists preview_preferences (
      user_id text primary key, checklistLeft integer not null default 0,
      newestFirst integer not null default 0, checklistMinimized integer not null default 0
    )`);
    if (!db.prepare('pragma table_info(preview_preferences)').all().some(column => column.name === 'checklistMinimized'))
      db.exec('alter table preview_preferences add column checklistMinimized integer not null default 0');
    db.exec(`create table if not exists preview_checklist_scroll (
      user_id text not null, card_number integer not null, scroll_top real not null,
      primary key (user_id, card_number)
    )`);
    if (change !== undefined) {
      const keys = fields.filter(key => Object.hasOwn(change, key));
      if (keys.length) db.prepare(`insert into preview_preferences(user_id,${keys.join(',')})
        values (?,${keys.map(() => '?').join(',')}) on conflict(user_id) do update set
        ${keys.map(key => `${key}=excluded.${key}`).join(',')}`)
        .run(userId, ...keys.map(key => Number(change[key])));
      if (Object.hasOwn(change, 'checklistScrollTop')) db.prepare(`
        insert into preview_checklist_scroll(user_id,card_number,scroll_top) values (?,?,?)
        on conflict(user_id,card_number) do update set scroll_top=excluded.scroll_top
      `).run(userId, context.cardNumber, change.checklistScrollTop);
    }
    const saved = db.prepare('select checklistLeft,newestFirst,checklistMinimized from preview_preferences where user_id=?').get(userId);
    const scroll = db.prepare('select scroll_top from preview_checklist_scroll where user_id=? and card_number=?')
      .get(userId, context.cardNumber);
    db.exec('COMMIT');
    return { checklistLeft: !!saved?.checklistLeft, newestFirst: !!saved?.newestFirst,
      checklistMinimized: !!saved?.checklistMinimized, ...(scroll && { checklistScrollTop: scroll.scroll_top }) };
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  } finally { db.close(); }
}
