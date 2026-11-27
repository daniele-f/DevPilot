import { DatabaseSync } from 'node:sqlite';
import { LocalSessions } from './sessions.mjs';
import { TextRewrites } from './text-rewrites.mjs';
import { modelPreference } from './codex-models.mjs';
import { fail } from './workspace.mjs';

// Loaded from the trusted launcher, never from the selected worktree. Read live
// authentication/configuration without constructing CodexRuns or recovering runs.
export function previewRewrites(databasePath, browserOrigin, { command, Rpc } = {}) {
  const db = new DatabaseSync(databasePath, { readOnly: true, timeout: 5000 });
  const sessions = new LocalSessions(db, { readOnly: true });
  const checkProject = (userId, projectId) => {
    if (!db.prepare('select id from projects where id=? and owner_id=?').get(projectId, userId))
      fail(404, 'Project not found.');
  };
  const rewrites = new TextRewrites({
    config(userId, projectId) {
      checkProject(userId, projectId);
      return db.prepare('select cwd from codex_projects where project_id=?').get(projectId) ?? { cwd: '' };
    },
    projectModel(userId, projectId) {
      checkProject(userId, projectId);
      return modelPreference(db, 'project', projectId);
    },
  }, command, Rpc ? { Rpc } : {});
  return {
    async handle(request, response, projectId, cancel) {
      response.setHeader('Content-Type', 'application/json');
      response.setHeader('Cache-Control', 'no-store');
      const controller = new AbortController();
      const disconnected = () => { if (!response.writableEnded) controller.abort(); };
      response.once('close', disconnected);
      try {
        if (request.headers.origin && request.headers.origin !== browserOrigin) fail(403, 'This workspace does not allow requests from that origin.');
        if (request.headers['x-devpilot-local'] !== '1') fail(403, 'Local request header is required.');
        const token = request.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith('devpilot_local='))?.slice('devpilot_local='.length);
        const userId = sessions.get(token)?.userId;
        if (!userId) fail(401, 'Sign in to use the local workspace.');
        if (!request.headers['content-type']?.startsWith('application/json')) fail(400, 'JSON is required.');
        const chunks = [];
        let size = 0;
        for await (const chunk of request) {
          size += chunk.length;
          if (size > 256000) fail(413, 'Request is too large.');
          chunks.push(chunk);
        }
        let value;
        try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch { fail(400, 'Invalid JSON.'); }
        if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'JSON object is required.');
        const result = cancel ? await rewrites.cancel(userId, projectId, value)
          : await rewrites.rewrite(userId, projectId, value, { signal: controller.signal });
        response.end(JSON.stringify(result));
      } catch (error) {
        if (!response.destroyed) {
          response.statusCode = error.status ?? 500;
          response.end(JSON.stringify({ error: error.message }));
        }
      } finally { response.off('close', disconnected); }
    },
    async close() {
      await rewrites.close();
      await Promise.all([...rewrites.active.values()].map(entry => entry.done));
      db.close();
    },
  };
}
