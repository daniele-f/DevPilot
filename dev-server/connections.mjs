import { mcpConfiguration, serverName } from './mcp-config.mjs';
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fail, text } from "./workspace.mjs";
const columns =
  `id,project_id,name,permission,created_at,last_used_at,revoked_at,
   (select permission from oauth_project_consent where connection_id=ai_connections.id) as oauth_consent`;
const digest = (token) => createHash("sha256").update(token).digest("hex");
export class Connections {
  constructor(db, workspace, mcpUrl) {
    this.db = db;
    this.workspace = workspace;
    this.mcpUrl = mcpUrl;
  }
  list(userId, projectId) {
    this.workspace.project(projectId, userId);
    return this.db
      .prepare(
        `select ${columns} from ai_connections where project_id=? order by created_at,rowid`,
      )
      .all(projectId);
  }
  create(userId, projectId, value) {
    this.workspace.project(projectId, userId);
    const name = text(value.name, 80);
    if (!["read", "edit"].includes(value.permission))
      fail(400, "Choose read-only or edit permission.");
    const id = randomUUID();
    const token = `dp_${randomBytes(32).toString("hex")}`;
    this.db
      .prepare("insert into ai_connections values (?,?,?,?,?,?,?,?)")
      .run(
        id,
        projectId,
        name,
        value.permission,
        digest(token),
        new Date().toISOString(),
        null,
        null,
      );
    const configuration = mcpConfiguration(id, this.mcpUrl(), token);
    return {
      ...this.db
        .prepare(`select ${columns} from ai_connections where id=?`)
        .get(id),
      token,
      configuration,
    };
  }
  // One-time desktop migration on a fresh launch, never on a hot reload.
  // Never infer that a used connection was abandoned from its age or name.
  migrateDesktopDrafts() {
    this.workspace.asActor('system', () => {
      const marker = 'desktop-transient-setup-v1';
      if (this.db.prepare('select 1 from schema_migrations where name=?').get(marker)) return;
      this.db.exec(`delete from ai_connections as c
        where c.last_used_at is null and c.revoked_at is null and c.name='Codex Desktop'
        and not exists(select 1 from oauth_project_consent where connection_id=c.id)
        and not exists(select 1 from oauth_tokens where connection_id=c.id)
        and not exists(select 1 from oauth_consumed_refresh where connection_id=c.id);
        delete from wizard_connection_keys where connection_id in
          (select id from ai_connections where last_used_at is not null);`);
      this.db.prepare('insert into schema_migrations(name) values (?)').run(marker);
    });
  }
  // Only hashes live here. Pending tokens cannot authorize tools or survive restart.
  pending = new Map();
  createWizardConnection(userId, projectId, permission, settings = false) {
    const project = this.workspace.project(projectId, userId);
    if (!settings && project.onboarding !== 'connect') fail(409, 'Project setup has changed. Refresh the workspace.');
    if (!['read','edit'].includes(permission)) fail(400, 'Choose read-only or edit permission.');
    const id = randomUUID();
    const token = 'dp_' + randomBytes(32).toString('hex');
    const discardKey = randomBytes(32).toString('hex');
    const grant = {id, project_id:projectId, name:'Codex Desktop', permission,
      created_at:new Date().toISOString(), last_used_at:null, revoked_at:null};
    this.pending.set(id, {...grant, owner_id:userId, tokenHash:digest(token), keyHash:digest(discardKey), settings});
    return {...grant, token, discardKey, configuration:mcpConfiguration(id, this.mcpUrl(), token)};
  }
  setupGrant(userId, projectId, id, key) {
    this.workspace.project(projectId, userId);
    if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) fail(400, 'Missing setup key.');
    const grant = this.pending.get(id);
    if (grant && (grant.owner_id !== userId || grant.project_id !== projectId || grant.keyHash !== digest(key)))
      fail(404, 'Setup connection not found.');
    return grant;
  }
  installWizardConfig(userId, projectId, id, value, install) {
    if (typeof value?.token !== 'string' || !/^dp_[a-f0-9]{64}$/.test(value.token) ||
        Object.keys(value).length !== 2) fail(400, 'Invalid setup request.');
    const grant = this.setupGrant(userId, projectId, id, value.discardKey);
    if (!grant || grant.tokenHash !== digest(value.token))
      fail(409, 'Setup expired or already completed. Check Project connections before starting again.');
    if (!grant.settings && this.workspace.project(projectId,userId).onboarding !== 'connect')
      fail(409, 'Project setup has changed. Refresh the workspace.');
    const otherIds = this.list(userId,projectId).map(row => row.id);
    for (const row of this.pending.values()) if (row.project_id === projectId && row.id !== id) otherIds.push(row.id);
    const receipt = install({id, url:this.mcpUrl(), token:value.token, otherIds});
    if (receipt?.projectConfigured) {
      this.pending.delete(id);
      return {installed:false, discarded:true, message:'This project is already configured in Codex. The new uninstalled connection was discarded. To change access, use the existing connection in Project Settings.'};
    }
    grant.originalHash ??= receipt;
    return {installed:true};
  }
  initialized(connection) {
    const grant = this.pending.get(connection.id);
    this.workspace.asActor('user', () => {
      if (grant) {
        this.workspace.project(grant.project_id, grant.owner_id);
        this.db.prepare('insert into ai_connections values (?,?,?,?,?,?,?,null)').run(
          grant.id, grant.project_id, grant.name, grant.permission, grant.tokenHash, grant.created_at, new Date().toISOString());
      }
      this.db.prepare(`insert or ignore into project_ai_success(project_id,evidence)
        select project_id,'MCP initialized' from project_onboarding where project_id=?`).run(connection.project_id);
    }, connection.owner_id);
    if (grant) this.pending.delete(grant.id);
  }
  deleteProject(userId, projectId, install) {
    // Snapshot grants under the same write lock as deletion. Only touch the
    // personal file after the revocations and project deletion have committed.
    const rows = this.workspace.asActor('user', () => {
      this.workspace.project(projectId, userId);
      const grants = this.db.prepare(`select c.id, c.token_hash as tokenHash, k.original_config_hash as originalHash
        from ai_connections c left join wizard_connection_keys k on k.connection_id=c.id
        where c.project_id=? order by c.rowid desc`).all(projectId);
      this.workspace.deleteProject(userId, projectId);
      return grants;
    }, userId);
    for (const grant of this.pending.values()) {
      if (grant.project_id !== projectId || grant.owner_id !== userId) continue;
      this.pending.delete(grant.id);
      rows.unshift(grant);
    }
    if (!rows.length) return null;
    const removals = rows.map(row => ({ ...row, url: this.mcpUrl(), header: '[mcp_servers.' + serverName(row.id) + ']' }));
    const pending = new Set(removals.map(entry => entry.header));
    const unmatched = new Set();
    if (install) {
      try {
        install({ removals, pending, unmatched });
        return unmatched.size ? { cleanupHeaders: [...unmatched] } : null;
      } catch {
        // The atomic swap failed. All sections found on disk may still exist.
      }
    }
    return { cleanupHeaders: [...pending] };
  }
  abandonSetup(userId, projectId, id, key, install) {
    const grant = this.setupGrant(userId, projectId, id, key);
    if (!grant || grant.originalHash || install({inspectDraft:true, id, tokenHash:grant.tokenHash}) !== true)
      return {discarded:false};
    this.pending.delete(id);
    return {discarded:true};
  }
  discardUnused(userId, projectId, id, key, install) {
    const grant = this.setupGrant(userId, projectId, id, key);
    if (!grant) {
      const row = this.db.prepare('select project_id,last_used_at from ai_connections where id=?').get(id);
      if (!row) return {discarded:true};
      if (row.project_id !== projectId || !row.last_used_at) fail(404, 'Setup connection not found.');
      return {discarded:false};
    }
    install?.({id,url:this.mcpUrl(),tokenHash:grant.tokenHash,originalHash:grant.originalHash});
    this.pending.delete(id);
    return {discarded:true};
  }
  changeAccess(userId, projectId, id, value) {
    this.workspace.project(projectId, userId);
    const { permission, expected } = value ?? {};
    if (!['read', 'edit'].includes(permission) || !['read', 'edit'].includes(expected) || expected === permission)
      fail(400, 'Choose a different access level.');
    const current = this.db.prepare(`select ${columns} from ai_connections
      where project_id=? and id=? and revoked_at is null`).get(projectId, id);
    if (!current) fail(404, 'Connection not found.');
    if (current.permission !== expected) fail(409, 'Access changed. Refresh the connection list and try again.');
    if (permission === 'edit' && current.oauth_consent === 'read')
      fail(403, 'This OAuth connection was authorized for read-only access. Authorize edit access in Codex first.');
    const updated = this.db.prepare(`update ai_connections set permission=?
      where project_id=? and id=? and permission=? and revoked_at is null
      returning ${columns}`).get(permission, projectId, id, expected);
    if (!updated) fail(409, 'Connection changed. Refresh the connection list and try again.');
    return updated;
  }
  revoke(userId, projectId, id) {
    this.workspace.project(projectId, userId);
    const connection = this.db
      .prepare("select id from ai_connections where id=? and project_id=?")
      .get(id, projectId);
    if (!connection) fail(404, "Connection not found.");
    this.db.prepare("delete from ai_connections where id=?").run(id);
    return null;
  }
  authorize(header, handshake = false) {
    const match = header?.match(/^Bearer (dp_[a-f0-9]{64})$/);
    if (!match) fail(401, "A valid project connection token is required.");
    const connection = this.db
      .prepare(
        "select c.*,p.owner_id from ai_connections c join projects p on p.id=c.project_id where c.token_hash=? and c.revoked_at is null",
      )
      .get(digest(match[1]));
    if (!connection && handshake) {
      const hash = digest(match[1]);
      for (const grant of this.pending.values()) {
        if (grant.tokenHash !== hash) continue;
        this.workspace.project(grant.project_id, grant.owner_id);
        return grant;
      }
    }
    if (!connection) fail(401, "Connection is invalid or revoked.");
    const used = this.db.prepare("update ai_connections set last_used_at=? where id=? and revoked_at is null")
      .run(new Date().toISOString(), connection.id);
    if (!used.changes) fail(401, "Connection is invalid or revoked.");
    return connection;
  }
}
