export { personalMcpInstaller } from './mcp-config.mjs';
import { openPersonalConfig } from './personal-config.mjs';
import { createLocatedProject, navigateSetup, pickProjectFolder } from './project-location.mjs';
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Workspace, fail } from "./workspace.mjs";
import { Connections } from "./connections.mjs";
import { handleMcp } from "./mcp.mjs";
import { workspaceIdentity } from "./workspace-identity.mjs";
import { LocalOAuth } from "./oauth.mjs";
import { LocalSessions, REMEMBERED_SESSION_SECONDS } from "./sessions.mjs";
import { CodexRuns } from "./codex-runs.mjs";
import { CodexCpu } from './codex-cpu.mjs';
import { CodexUsage } from './codex-stats.mjs';
import { TextRewrites } from './text-rewrites.mjs';
import { previewWorkspaceMutation, previewIntegrationRequest } from './preview-guard.mjs';
import { previewChecklist } from './preview-checklist.mjs';
import { previewPreferences } from './preview-preferences.mjs';
import { noteImageDimensions } from './note-images.mjs';
import { readGitGraph } from './git-graph.mjs';
import { projectStashes } from './git-stashes.mjs';
import { ProjectPlanning } from './project-planning.mjs';
import { ReleaseCi } from './release-ci.mjs';

async function body(request, limit = 256000) {
  if (!request.headers["content-type"]?.startsWith("application/json"))
    fail(415, "JSON is required.");
  let bytes = 0;
  const chunks = [];
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > limit) fail(413, "Request is too large.");
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value))
      fail(400, "Expected a JSON object.");
    return value;
  } catch (error) {
    if (error.status) throw error;
    fail(400, "Invalid JSON.");
  }
}

export async function startLocalServer({
  databasePath = resolve(".local/devpilot.sqlite"),
  port = 4202,
  browserOrigin = process.env.DEVPILOT_BROWSER_ORIGIN || "",
  sessionCookie = 'devpilot_local',
  sessionDatabasePath,
  previewContext = null,
  codexCommand,
  releaseCiOptions,
  desktopRequest,
  installMcp,
  migrateDesktopDrafts = false,
  openConfig = openPersonalConfig,
} = {}) {
  if (!/^[a-zA-Z0-9_]+$/.test(sessionCookie)) throw new Error('Invalid local session cookie name.');
  if (databasePath !== ":memory:")
    await mkdir(dirname(databasePath), { recursive: true });
  const desktopInstaller = desktopRequest && !previewContext && !sessionDatabasePath ? installMcp : undefined;
  const db = new DatabaseSync(databasePath, { timeout: 5000 });
  db.exec(
    "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; create table if not exists schema_migrations(name text primary key);",
  );
  const migrationDirectory = new URL("./migrations/", import.meta.url);
  for (const name of (await readdir(migrationDirectory))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    if (db.prepare("select name from schema_migrations where name=?").get(name))
      continue;
    // SQLite requires foreign keys disabled outside a table-rebuild transaction.
    const rebuildItems = name === '022_brainstorm.sql';
    if (rebuildItems) db.exec('PRAGMA foreign_keys=OFF');
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(await readFile(new URL(name, migrationDirectory), "utf8"));
      if (rebuildItems && db.prepare('PRAGMA foreign_key_check').all().length)
        throw new Error('Brainstorm migration would break existing references.');
      db.prepare("insert into schema_migrations values (?)").run(name);
      db.exec("COMMIT");
      if (rebuildItems) db.exec('PRAGMA foreign_keys=ON');
    } catch (error) {
      db.exec("ROLLBACK");
      db.close();
      throw error;
    }
  }
  if (!db.prepare("select id from users where username=?").get("dev")) {
    const salt = randomBytes(16).toString("hex");
    db.prepare("insert into users values (?,?,?,?)").run(
      "local-dev",
      "dev",
      salt,
      scryptSync("dev", salt, 64).toString("hex"),
    );
  }
  // Preview content remains in its snapshot; authentication follows the live workspace.
  const authDb = sessionDatabasePath ? new DatabaseSync(sessionDatabasePath, { timeout: 5000, readOnly: true }) : db;
  const sessions = new LocalSessions(authDb, { readOnly: !!sessionDatabasePath });
  const workspace = new Workspace(db);
  const codex = new CodexRuns(db, workspace, codexCommand, { browserOrigin });
  const planning = new ProjectPlanning(db, workspace, codex);
  const releaseCi = planning.releaseCi = !previewContext && !sessionDatabasePath
    ? new ReleaseCi(db, workspace, codex, releaseCiOptions) : null;
  const codexCpu = new CodexCpu();
  const codexUsage = new CodexUsage(codexCommand);
  const rewrites = new TextRewrites(codex, codexCommand);
  const streams = new Set();
  const revisionQuery = db.prepare("select project_id,user_id,revision from card_revisions");
  const revisions = new Map(revisionQuery.all().map(row => [row.project_id, row.revision]));
  const noteEventQuery = db.prepare("select * from note_events where sequence>? order by sequence");
  let noteCursor = db.prepare("select coalesce(max(sequence),0) as sequence from note_events").get().sequence;
  const connections = new Connections(
    db,
    workspace,
    () => `http://127.0.0.1:${server.address().port}/mcp`,
  );
  if (desktopInstaller && migrateDesktopDrafts) connections.migrateDesktopDrafts();
  const oauth = new LocalOAuth(db, workspace, connections, () => `http://127.0.0.1:${server.address().port}`);
  let oauthRouter;
  const account = (userId) => {
    const user = authDb
      .prepare("select id,username from users where id=?")
      .get(userId);
    return user ? { id: user.id, email: user.username } : null;
  };
  let closed = false;
  let requests = 0;
  let oauthRequests = 0;
  const server = createServer(async (request, response) => {
    if (closed) {
      response.writeHead(503, { Connection: 'close' });
      response.end();
      return;
    }
    requests++;
    response.setHeader("Content-Type", "application/json");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const url = new URL(request.url, "http://localhost");
      const path = url.pathname;
      if (
        !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(
          request.headers.host ?? "",
        )
      )
        fail(403, "Local requests only.");
      if (request.headers.origin) {
        let origin;
        try {
          origin = new URL(request.headers.origin);
        } catch {
          fail(403, "Local requests only.");
        }
        // Cookies are shared across ports. A localhost preview is a different
        // origin and must never be trusted merely because its hostname is local.
        const apiOrigin = `http://${request.headers.host}`;
        const frontendOrigin = browserOrigin || 'http://127.0.0.1:4200';
        if (origin.origin !== apiOrigin && !(origin.origin === frontendOrigin && path.startsWith('/api/')))
          fail(403, "This workspace does not allow requests from that origin.");
      }
      const method = request.method;
      if (desktopRequest && await desktopRequest(request, response, url)) return;
      if ((previewContext || sessionDatabasePath) && previewIntegrationRequest(path))
        fail(403, 'Integrations are disabled in previews. Use the main workspace.');
      if ((sessionDatabasePath && method !== 'GET' && path.startsWith('/api/auth/')) ||
          (previewContext && ['/api/auth/password', '/api/auth/display-name'].includes(path) && method === 'PATCH'))
        fail(403, 'Manage your sign-in in the main workspace. Preview authentication is read-only.');
      if (path.startsWith("/.well-known/") || ["/authorize", "/token", "/register", "/revoke", "/oauth/consent"].includes(path)) {
        oauthRouter ??= oauth.router();
        oauthRequests++;
        response.once('close', () => { oauthRequests--; });
        oauthRouter(request, response);
        return;
      }
      if (path === "/mcp") {
        const authorize = (handshake = false) =>
          request.headers.authorization?.startsWith("Bearer dpo_")
            ? oauth.authorizeAccess(request.headers.authorization)
            : connections.authorize(request.headers.authorization, handshake);
        authorize(true);
        if (method !== "POST") {
          response.setHeader("Allow", "POST");
          fail(405, "Use MCP Streamable HTTP POST requests.");
        }
        const parsedBody = await body(request, 22000000);
        await handleMcp(
          request,
          response,
          parsedBody,
          workspace,
          authorize(['initialize','notifications/initialized'].includes(parsedBody?.method)),
          () => authorize(),
          () => connections.initialized(authorize(true)),
        );
        return;
      }
      const eventProject = method === "GET" && (path === "/api/events" ? [path, null] : path.match(/^\/api\/projects\/([^/]+)\/events$/));
      const imageRequest = (method === 'GET' || method === 'HEAD') && path.match(/^\/api\/note-images\/([a-f0-9-]{36})$/);
      const commitLink = method === 'GET' && /^\/api\/projects\/[^/]+\/planning\/commits\/[a-f0-9-]{36}$/.test(path);
      if (request.headers["x-devpilot-local"] !== "1" && !eventProject && !imageRequest && !commitLink)
        fail(403, "Local request header is required.");
      const token = request.headers.cookie
        ?.split(";")
        .map((value) => value.trim())
        .find((value) => value.startsWith(`${sessionCookie}=`))
        ?.slice(sessionCookie.length + 1);
      const session = token ? sessions.get(token) : null;
      const userId = session?.userId ?? null;
      if (imageRequest) {
        if (!userId) fail(401, 'Sign in to use the local workspace.');
        const image = workspace.noteImage(userId, imageRequest[1]);
        response.setHeader('Content-Type', image.mime_type);
        response.setHeader('Content-Length', image.data.length);
        const dimensions = noteImageDimensions(image.data);
        if (dimensions) {
          response.setHeader('X-Image-Width', dimensions.width);
          response.setHeader('X-Image-Height', dimensions.height);
        }
        response.end(method === 'HEAD' ? undefined : image.data);
        return;
      }
      if (eventProject) {
        if (!userId) fail(401, "Sign in to use the local workspace.");
        const projectId = eventProject[1];
        if (projectId) workspace.project(projectId, userId);
        response.setHeader("Content-Type", "text/event-stream");
        response.setHeader("X-Accel-Buffering", "no");
        response.write("event: ready\ndata: {}\n\n");
        streams.add(response);
        const changed = (change) => {
          if (!sessions.get(token)) { response.end(); return; }
          if (change.userId === userId && (!projectId || change.projectId === projectId))
            response.write("event: change\ndata: {}\n\n");
        };
        workspace.changes.on("items", changed);
        const noteChanged = (change) => {
          if (!sessions.get(token)) { response.end(); return; }
          if (change.userId !== userId || (projectId && change.projectId !== projectId)) return;
          // Recheck access before sending note text stored by an earlier write.
          try { workspace.project(change.projectId, userId); } catch { return; }
          response.write(`event: note\ndata: ${JSON.stringify(change.event)}\n\n`);
        };
        const resync = () => {
          if (!sessions.get(token)) { response.end(); return; }
          response.write("event: resync\ndata: {}\n\n");
        };
        workspace.changes.on("notes", noteChanged);
        workspace.changes.on("resync", resync);
        const heartbeat = setInterval(() => {
          if (!sessions.get(token)) response.end();
          else response.write(": heartbeat\n\n");
        }, 25000);
        response.on("close", () => {
          clearInterval(heartbeat);
          workspace.changes.off("items", changed);
          workspace.changes.off("notes", noteChanged);
          workspace.changes.off("resync", resync);
          streams.delete(response);
        });
        return;
      }
      let result;
      let match;
      if (path === "/api/health" && method === "GET")
        result = {
          name: "DevPilot local API",
          workspace_id: workspaceIdentity(databasePath),
          capabilities: ["sqlite", "connections", "mcp"],
        };
      else if (path === "/api/auth/session" && method === "GET")
        result = userId ? account(userId) : null;
      else if (path === "/api/auth/login" && method === "POST") {
        const value = await body(request);
        const user = authDb
          .prepare("select * from users where username=?")
          .get(typeof value.username === "string" ? value.username.trim() : "");
        const password =
          typeof value.password === "string" ? value.password : "";
        if (password.length > 2000) fail(400, "Password is too long.");
        const supplied = scryptSync(password, user?.salt ?? "invalid-user", 64);
        const expected = user
          ? Buffer.from(user.password_hash, "hex")
          : Buffer.alloc(64);
        if (!user || !timingSafeEqual(supplied, expected))
          fail(401, "Incorrect username or password.");
        const remember = value.remember === true;
        const next = sessions.create(user.id, token, remember);
        response.setHeader(
          "Set-Cookie",
          `${sessionCookie}=${next}; HttpOnly; SameSite=Strict; Path=/api${remember ? `; Max-Age=${REMEMBERED_SESSION_SECONDS}` : ""}`,
        );
        result = account(user.id);
      } else if (path === "/api/auth/logout" && method === "POST") {
        if (token) sessions.delete(token);
        response.setHeader(
          "Set-Cookie",
          `${sessionCookie}=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0`,
        );
        result = null;
      } else {
        if (!userId) fail(401, "Sign in to use the local workspace.");
        // Snapshot configuration includes real repository paths and Codex uses
        // the user's machine-wide integrations. Never execute it from previews.
        if ((previewContext || sessionDatabasePath) && previewWorkspaceMutation(method, path))
          fail(403, 'Agent and workspace actions are disabled in previews. Use the main workspace.');
        const boardRoute = path.match(/^\/api\/projects\/([^/]+)\/(planning|git-stashes|git-graph|story-views|images|items|codex\/rewrite)(?:\/|$)/);
        if (boardRoute && !(boardRoute[2] === 'items' && method === 'GET') &&
            workspace.project(boardRoute[1], userId).onboarding)
          fail(409, 'Connect AI to unlock the board.');
        if (path === '/api/auth/display-name' && ['GET', 'PATCH'].includes(method)) {
          const readOnly = Boolean(previewContext || sessionDatabasePath);
          if (method === 'PATCH') {
            const value = await body(request);
            if (value?.accountId !== userId) fail(409, 'Your signed-in account changed. Reload and retry.');
            const name = typeof value.name === 'string' ? value.name.trim() : '';
            if (!name || name.length > 80 || /[\0\r\n]/.test(name))
              fail(400, 'Enter a display name of 1 to 80 characters on one line.');
            authDb.exec('BEGIN IMMEDIATE');
            try {
              if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to change your display name.');
              const conflict = value.importOnly === true ? 'do nothing' : 'do update set display_name=excluded.display_name';
              authDb.prepare(`insert into account_display_names values (?,?) on conflict(user_id) ${conflict}`).run(userId, name);
              authDb.exec('COMMIT');
            } catch (error) {
              authDb.exec('ROLLBACK');
              throw error;
            }
          }
          // A preview can be running newer code than the main workspace.
          const available = !sessionDatabasePath || authDb.prepare(
            "select 1 from sqlite_schema where type='table' and name='account_display_names'").get();
          const saved = available ? authDb.prepare('select display_name from account_display_names where user_id=?').get(userId) : null;
          result = { accountId: userId, name: saved?.display_name ?? null, readOnly };
        }
        else if (path === '/api/auth/password' && method === 'PATCH') {
          const value = await body(request);
          const current = value?.currentPassword;
          const replacement = value?.newPassword;
          if (typeof current !== 'string' || !current || current.length > 2000)
            fail(400, 'Enter your current password.');
          if (typeof replacement !== 'string' || !replacement.trim() || replacement.length < 8 || replacement.length > 2000)
            fail(400, 'Use a new password of 8 to 2000 characters.');
          if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to change your password.');
          const user = authDb.prepare('select salt, password_hash from users where id=?').get(userId);
          if (!user || !timingSafeEqual(scryptSync(current, user.salt, 64), Buffer.from(user.password_hash, 'hex')))
            fail(403, 'The current password is incorrect.');
          if (current === replacement) fail(400, 'Choose a password different from your current password.');
          const salt = randomBytes(16).toString('hex');
          const hash = scryptSync(replacement, salt, 64).toString('hex');
          authDb.exec('BEGIN IMMEDIATE');
          try {
            if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to change your password.');
            const updated = authDb.prepare('update users set salt=?, password_hash=? where id=? and password_hash=?')
              .run(salt, hash, userId, user.password_hash);
            if (!updated.changes) fail(409, 'Your password has changed. Sign in again and retry.');
            sessions.deleteOthers(userId, token);
            authDb.exec('COMMIT');
          } catch (error) {
            authDb.exec('ROLLBACK');
            throw error;
          }
          result = null;
        }
        else if (path === '/api/preview-context' && method === 'GET') result = previewContext;
        else if (path === '/api/preview-preferences' && ['GET', 'PATCH'].includes(method))
          result = previewPreferences(sessionDatabasePath, previewContext, userId,
            method === 'PATCH' ? await body(request) : undefined);
        else if (path === '/api/preview-checklist' && ['GET', 'PATCH'].includes(method))
          result = previewChecklist(sessionDatabasePath, previewContext, userId,
            method === 'PATCH' ? await body(request) : undefined);
        else if (path === '/api/preview-status' && method === 'GET') {
          // Read the live workspace, never the preview snapshot. Do not create a
          // CodexRuns here: its startup recovery would interrupt live writers.
          result = previewContext ? authDb.prepare(`
            select r.status, r.pending from codex_runs r
            join items i on i.id=r.item_id join projects p on p.id=i.project_id
            where i.card_number=? and p.owner_id=?
            order by r.rowid desc limit 1
          `).get(previewContext.cardNumber, userId) ?? null : null;
          if (result) result = { status: result.status, approval: result.status === 'waiting' &&
            JSON.parse(result.pending).some(request => request.kind === 'approval') };
        }
        else if (path === '/api/connections/open-config' && method === 'POST' && desktopRequest && !previewContext && !sessionDatabasePath) {
          const value = await body(request, 128);
          if (url.search || Object.keys(value).length) fail(400, 'This action takes no parameters.');
          if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to open your configuration.');
          await openConfig();
          result = null;
        }
        else if (path === "/api/connections/server" && method === "GET")
          result = { url: `http://127.0.0.1:${server.address().port}/mcp` };
        else if (path === '/api/codex/runs' && method === 'GET') result = codex.overview(userId);
        else if (path === '/api/codex/stats/usage' && method === 'GET') result = await codexUsage.read();
        else if (path === '/api/codex/stats/cpu' && method === 'GET') result = await codexCpu.read();
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/codex\/rewrite\/cancel$/)) && method === 'POST')
          result = await rewrites.cancel(userId, match[1], await body(request));
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/codex\/rewrite$/)) && method === 'POST') {
          const controller = new AbortController();
          const disconnected = () => { if (!response.writableEnded) controller.abort(); };
          response.once('close', disconnected);
          if (request.aborted || response.destroyed) controller.abort();
          try { result = await rewrites.rewrite(userId, match[1], await body(request), { signal: controller.signal }); }
          finally { response.off('close', disconnected); }
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/(?:codex\/models|codex-model-options)$/)) && method === 'GET') {
          if (previewContext || sessionDatabasePath) {
            workspace.project(match[1], userId);
            result = [
              { id: 'preview-sample-1', label: 'Sample model 1' },
              { id: 'preview-sample-2', label: 'Sample model 2' },
            ];
          } else {
            result = await codex.models(userId, match[1]);
          }
        }
        // Preference writes only touch the current workspace database. In a
        // preview that is the snapshot, and the route never starts Codex.
        else if ((match = path.match(/^\/api\/(projects|items)\/([^/]+)\/(?:codex\/model|codex-model-preference)$/))) {
          if (!['GET', 'PUT'].includes(method)) fail(404, 'Route not found.');
          const value = method === 'PUT' ? await body(request) : undefined;
          result = match[1] === 'projects' ? codex.projectModel(userId, match[2], value) : codex.storyModel(userId, match[2], value);
        }
          else if ((match = path.match(/^\/api\/projects\/([^/]+)\/codex\/text-settings$/))) {
            if (!['GET', 'PUT'].includes(method)) fail(404, 'Route not found.');
            result = codex.textSettings(userId, match[1], method === 'PUT' ? await body(request) : undefined);
          }
          else if ((match = path.match(/^\/api\/(projects|items)\/([^/]+)\/codex\/permissions$/))) {
          if (!['GET', 'PUT'].includes(method)) fail(404, 'Route not found.');
          const value = method === 'PUT' ? await body(request) : undefined;
          result = match[1] === 'projects' ? codex.projectPermissions(userId, match[2], value) : codex.cardPermissions(userId, match[2], value);
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/codex\/repository$/))) {
          if (previewContext || sessionDatabasePath) fail(403, 'Use the main workspace to manage repositories.');
          if (!['GET', 'PUT'].includes(method)) fail(404, 'Route not found.');
          const value = method === 'PUT' ? await body(request) : undefined;
          result = await codex.repository(userId, match[1], value, () => {
            if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to manage repositories.');
          });
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/codex$/))) {
          if (method === 'GET') result = codex.config(userId, match[1]);
          else if (method === 'PUT') result = await codex.configure(userId, match[1], await body(request));
          else fail(404, 'Route not found.');
        }
        else if ((match = path.match(/^\/api\/items\/([^/]+)\/brainstorms(?:\/([^/]+))?$/)) && method === 'GET') result = codex.threads(userId, match[1], match[2]);
        else if ((match = path.match(/^\/api\/items\/([^/]+)\/context-stories\/([^/]+)$/)) && ['PUT', 'DELETE'].includes(method))
          result = workspace.setContextStory(userId, match[1], match[2], method === 'PUT');
        else if ((match = path.match(/^\/api\/items\/([^/]+)\/fork$/))) {
          if (method === 'GET') result = codex.forkOptions(userId, match[1]);
          else if (method === 'POST') result = codex.fork(userId, match[1], await body(request));
          else fail(404, 'Route not found.');
        }
        else if ((match = path.match(/^\/api\/items\/([^/]+)\/changed-files$/)) && method === 'GET') {
          result = codex.changedFiles(userId, match[1], url.searchParams.get('file'), url.searchParams.get('context') === 'full');
        }
        else if ((match = path.match(/^\/api\/items\/([^/]+)\/codex(?:\/(reply|stop|start-preview|stop-preview|prepare|merge|manual|managed|destination))?$/))) {
          if (method === 'GET' && !match[2]) result = codex.state(userId, match[1]);
          else if (method === 'POST' && !match[2]) result = await codex.start(userId, match[1], await body(request));
          else if (method === 'POST' && match[2] === 'reply') result = codex.reply(userId, match[1], await body(request));
          else if (method === 'POST' && match[2] === 'stop') result = await codex.stop(userId, match[1]);
          else if (method === 'POST' && ['start-preview', 'stop-preview'].includes(match[2])) result = await codex.preview(userId, match[1], match[2]);
          else if (method === 'POST' && ['prepare', 'merge', 'manual', 'managed', 'destination'].includes(match[2])) result = await codex.integrate(userId, match[1], match[2], await body(request));
          else fail(404, 'Route not found.');
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/planning(?:\/(milestones|preview|publish|commits|resolve|ci-fix|ci-recheck|candidate-ci)(?:\/([^/]+))?)?$/))) {
          const [, projectId, action, id] = match;
          if (method === 'GET' && !action) result = planning.read(userId, projectId, !previewContext && !sessionDatabasePath);
          else if (method === 'GET' && action === 'commits' && id) result = planning.commit(userId, projectId, id);
          else if (method === 'GET' && action === 'milestones' && !id) result = planning.milestones(userId, projectId);
          else if (action === 'milestones' && ((method === 'POST' && !id) || (method === 'PATCH' && id)))
            result = planning.milestone(userId, projectId, await body(request), id);
          else if (method === 'POST' && action === 'preview' && !id) {
            const value = request.headers['content-type'] || Number(request.headers['content-length']) || request.headers['transfer-encoding']
              ? await body(request) : {};
            result = planning.preview(userId, projectId, value.version);
          }
          else if (method === 'DELETE' && action === 'preview' && id) result = planning.cancel(userId, projectId, id);
          else if (method === 'POST' && action === 'resolve' && id) {
            const controller = new AbortController();
            const disconnected = () => { if (!response.writableEnded) controller.abort(); };
            response.once('close', disconnected);
            if (request.aborted || response.destroyed) controller.abort();
            try { result = await planning.resolveConflict(userId, projectId, id, controller.signal); }
            finally { response.off('close', disconnected); }
          }
          else if (method === 'DELETE' && action === 'resolve' && id) result = await planning.cancelRecovery(userId, projectId, id);
          else if (method === 'POST' && action === 'publish' && !id) result = planning.publish(userId, projectId, await body(request));
          else if (method === 'POST' && action === 'ci-fix' && id && releaseCi) result = await releaseCi.fix(userId, projectId, id);
          else if (method === 'POST' && action === 'ci-recheck' && id && releaseCi) result = releaseCi.recheck(userId, projectId, id);
          else if (method === 'POST' && action === 'candidate-ci' && id && releaseCi) result = planning.runCandidateCi(userId, projectId, id);
          else fail(404, 'Route not found.');
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/git-stashes(?:\/([0-9a-f]+)(\/apply)?)?$/))) {
          const [, projectId, hash, apply] = match;
          if (!((method === 'GET' && !apply) || (method === 'POST' && (!hash || apply))))
            fail(404, 'Route not found.');
          const value = method === 'POST' ? await body(request) : undefined;
          const { cwd } = codex.config(userId, projectId);
          result = projectStashes(cwd, method, hash, apply ? 'apply' : 'create', value, path => codex.assertStashIdle(path));
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/git-graph$/)) && method === 'GET') {
          const projectId = match[1];
          const { cwd } = codex.config(userId, projectId);
          const cards = db.prepare(`select i.id, i.card_number as cardNumber, i.title, w.branch,
            coalesce(w.project_target_branch, w.target_branch) as baseBranch
            from items i left join codex_worktrees w on w.item_id=i.id and w.root=?
            where i.project_id=?`).all(cwd, projectId);
          result = await readGitGraph(cwd, projectId, cards, url.searchParams);
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/story-views$/))) {
          if (method === 'GET') result = workspace.storyViews(userId, match[1]);
          else if (method === 'POST') result = workspace.recordStoryView(userId, match[1], (await body(request)).item_id);
          else fail(404, 'Route not found.');
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/images$/)) && method === 'POST')
          result = workspace.uploadImages(userId, match[1], await body(request, 22000000));
        else if (path === "/api/projects" && method === "GET")
          result = workspace.projects(userId);
        else if (path === "/api/projects" && method === "POST")
        {
          const value = await body(request);
          if (value.location !== undefined && (previewContext || sessionDatabasePath))
            fail(403, 'Project folders cannot be changed in previews.');
          result = value.location === undefined ? workspace.createProject(userId, value.name)
            : await createLocatedProject(workspace, codex, userId, value);
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/onboarding$/)) && method === 'POST') {
          if (previewContext || sessionDatabasePath) fail(403, 'Continue setup in the main workspace.');
          const action = await body(request);
          const checkSession = () => {
            if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to continue setup.');
          };
          checkSession();
          result = await navigateSetup(workspace, codex, userId, match[1], action, checkSession);
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/connections\/([^/]+)\/install$/)) && method === 'POST') {
          if (!desktopInstaller) fail(403, 'Desktop setup required.');
          if (url.search) fail(400, 'Invalid setup request.');
          const value = await body(request, 512);
          if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to continue setup.');
          result = connections.installWizardConfig(userId, match[1], match[2], value, desktopInstaller);
          if (result.discarded) response.statusCode = 409;
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/connections\/([^/]+)\/abandon$/)) && method === 'POST') {
          if (!desktopInstaller) fail(403, 'Desktop setup required.');
          const value = await body(request, 512);
          if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to continue setup.');
          result = connections.abandonSetup(userId, match[1], match[2], value?.discardKey, desktopInstaller);
        }
        else if ((match = path.match(/^\/api\/projects\/([^/]+)\/connections\/([^/]+)\/discard-unused$/)) && method === 'POST') {
          const value = await body(request);
          if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to continue setup.');
          result = connections.discardUnused(userId, match[1], match[2], value?.discardKey, desktopInstaller);
        }
        else if (path === '/api/project-folder' && method === 'POST' && desktopRequest && !previewContext && !sessionDatabasePath)
          result = { path: await pickProjectFolder() };
        else if (
          (match = path.match(
            /^\/api\/projects\/([^/]+)\/connections(?:\/([^/]+))?$/,
          ))
        ) {
          const projectId = match[1];
          const id = match[2];
          if (method === "GET" && !id)
            result = connections.list(userId, projectId);
          else if (method === "POST" && !id) {
            const value = await body(request);
            if (sessions.get(token)?.userId !== userId) fail(401, 'Sign in again to create a connection.');
            result = value?.wizard === true || desktopInstaller
              ? connections.createWizardConnection(userId, projectId, value.permission, value.wizard !== true)
              : connections.create(userId, projectId, value);
          }
          else if (method === "PATCH" && id) {
            const change = await body(request);
            if (sessions.get(token)?.userId !== userId) fail(401, "Sign in again to change access.");
            result = connections.changeAccess(userId, projectId, id, change);
          }
          else if (method === "DELETE" && id)
            result = connections.revoke(userId, projectId, id);
          else fail(404, "Route not found.");
        } else if ((match = path.match(/^\/api\/projects\/([^/]+)$/))) {
          if (method === "PATCH")
            result = workspace.renameProject(
              userId,
              match[1],
              (await body(request)).name,
            );
          else if (method === "DELETE")
            result = connections.deleteProject(userId, match[1], desktopInstaller);
          else fail(404, "Route not found.");
        } else if (
          (match = path.match(
            /^\/api\/projects\/([^/]+)\/items(?:\/([^/]+))?$/,
          ))
        ) {
          const projectId = match[1];
          const id = match[2];
          if (method === "GET" && !id)
            result = workspace.items(userId, projectId, true);
          else if ((method === "POST" && !id) || (method === "PATCH" && id)) {
            const value = await body(request);
            result = workspace.asActor('user', () => {
              const item = workspace.saveItem(userId, projectId, value, id);
              if (!id && Object.hasOwn(value, 'codex_model'))
                codex.storyModel(userId, item.id, { model: value.codex_model });
              return workspace.withContextStoryIds(item);
            }, userId);
          }
          else fail(404, "Route not found.");
        } else if (
          (match = path.match(/^\/api\/items\/([^/]+)\/archive$/)) &&
          method === "PATCH"
        )
          result = workspace.withContextStoryIds(workspace.archiveItem(
            userId,
            match[1],
            (await body(request)).archived,
          ));
        else if ((match = path.match(/^\/api\/items\/([^/]+)$/)) && method === "DELETE") {
          result = workspace.deleteItem(userId, match[1]);
        }
        else if ((match = path.match(/^\/api\/items\/([^/]+)\/activity\/([^/]+)$/)) && method === "DELETE") {
          result = workspace.deleteActivity(userId, match[1], match[2]);
        }
        else if ((match = path.match(/^\/api\/items\/([^/]+)\/activity$/)) && method === "GET") {
          result = workspace.activity(userId, match[1]);
        }
        else if ((match = path.match(/^\/api\/notes\/([^/]+)$/))) {
          if (method === "PATCH") result = workspace.editNote(userId, match[1], (await body(request)).body);
          else if (method === "DELETE") result = workspace.deleteNote(userId, match[1]);
          else fail(404, "Route not found.");
        }
        else if ((match = path.match(/^\/api\/items\/([^/]+)\/notes$/))) {
          if (method === "GET") result = workspace.notes(userId, match[1]);
          else if (method === "POST") {
            const value = await body(request, 22000000);
            result = workspace.addNote(
              userId,
              match[1],
              value.body,
              'user',
              value.images,
            );
          }
          else fail(404, "Route not found.");
        } else fail(404, "Route not found.");
      }
      response.end(JSON.stringify(result));
    } catch (error) {
      if (response.destroyed) return;
      if (response.headersSent) {
        response.end();
        return;
      }
      response.statusCode =
        error.status ??
        (typeof error.code === 'string' && error.code.startsWith("ERR_SQLITE_CONSTRAINT") ? 400 : 500);
      if (response.statusCode === 401)
        response.setHeader("WWW-Authenticate", `Bearer resource_metadata="http://127.0.0.1:${server.address().port}/.well-known/oauth-protected-resource/mcp"`);
      response.end(
        JSON.stringify({
          message:
            response.statusCode === 500
              ? "Local database request failed."
              : error.message,
          ...(error.stashWorktree ? { stashWorktree: error.stashWorktree } : {}),
        }),
      );
    } finally {
      requests--;
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
  } catch (error) {
    if (authDb !== db) authDb.close();
    db.close();
    throw error;
  }
  releaseCi?.schedule();
  // One small shared server-side query, regardless of how many clients connect.
  // SQL triggers make notifications include committed out-of-process writes too.
  const changeTimer = setInterval(() => {
    if (!streams.size) return;
    const noteEvents = noteEventQuery.all(noteCursor);
    if (noteEvents.length && noteEvents[0].sequence > noteCursor + 1) workspace.changes.emit("resync");
    for (const row of noteEvents) {
      noteCursor = row.sequence;
      workspace.changes.emit("notes", {
        userId: row.user_id, projectId: row.project_id,
        event: { id: `local:${row.sequence}`, operation: row.operation, note_id: row.note_id,
          item_id: row.item_id, ...(row.note_json ? { note: JSON.parse(row.note_json) } : {}) },
      });
    }
    for (const row of revisionQuery.all()) {
      if (revisions.get(row.project_id) === row.revision) continue;
      revisions.set(row.project_id, row.revision);
      workspace.changes.emit("items", { userId: row.user_id, projectId: row.project_id });
    }
  }, 500);
  const api = {
    url: `http://127.0.0.1:${server.address().port}`,
    restartWhenIdle() {
      const activePreview = [...codex.previews.entries.values()].some(entry =>
        ['starting', 'running', 'stopping'].includes(entry.status));
      if (closed || requests || oauthRequests || codex.live.size || codex.conflictPreparations.size ||
          planning.recoveries.size || rewrites.active.size || activePreview)
        return null;
      return api.close();
    },
    close: async () => {
      if (closed) return;
      closed = true;
      clearInterval(changeTimer);
      await releaseCi?.close();
      await rewrites.close();
      await planning.close();
      await codexUsage.close();
      await codex.close();
      for (const stream of streams) stream.end();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      db.close();
      if (authDb !== db) authDb.close();
    },
  };
  return api;
}

export function enableLauncherRestart(api) {
  if (!process.connected) return;
  process.on('message', message => {
    if (message !== 'devpilot-api-restart') return;
    const closing = api.restartWhenIdle();
    if (closing) {
      void closing.then(() => process.exit(75), error => {
        console.error('Unable to close the local DevPilot API:', error);
        process.exit(1);
      });
    } else if (process.connected) process.send('devpilot-api-busy');
  });
  process.send('devpilot-api-ready');
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const server = await startLocalServer();
  enableLauncherRestart(server);
  console.log(`DevPilot local SQLite API: ${server.url}`);
  console.log(`Database: ${resolve(".local/devpilot.sqlite")}`);
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => {
      void server.close().then(() => process.exit(0));
    });
}
