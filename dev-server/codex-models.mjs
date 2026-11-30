import { fail } from './workspace.mjs';

export function modelPreference(db, scope, id, value) {
  const [table, key] = scope === 'project'
    ? ['codex_project_models', 'project_id']
    : ['codex_story_models', 'item_id'];
  if (value === undefined) {
    return { model: db.prepare(`select model from ${table} where ${key}=?`).get(id)?.model ?? null };
  }
  const model = value?.model;
  if (model === null) {
    db.prepare(`delete from ${table} where ${key}=?`).run(id);
  } else {
    if (typeof model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(model))
      fail(400, 'Choose a valid Codex model or use the default.');
    db.prepare(`insert into ${table}(${key},model) values(?,?) on conflict(${key}) do update set model=excluded.model`).run(id, model);
  }
  return { model };
}

export async function listCodexModels(rpc) {
  const models = new Map();
  const cursors = new Set();
  let cursor;
  do {
    const { data, nextCursor } = await rpc.request('model/list', { cursor });
    for (const entry of data) {
      if (!entry.hidden && entry.model) {
        models.set(entry.model, { id: entry.model, label: entry.displayName || entry.model, isDefault: entry.isDefault });
      }
    }
    if (nextCursor && cursors.has(nextCursor)) throw new Error('Codex returned a repeated model catalog cursor.');
    cursor = nextCursor;
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return [...models.values()];
}

export async function defaultCodexModel(rpc, cwd) {
  const { config } = await rpc.request('config/read', { cwd, includeLayers: false });
  const model = config?.model || (await listCodexModels(rpc)).find(entry => entry.isDefault)?.id;
  if (!model) throw new Error('Codex did not report a default model for this conversation.');
  return model;
}
