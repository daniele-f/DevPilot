import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { prepareNoteImages } from "./note-images.mjs";
import { formatLegacyCommandNote } from './command-notes.mjs';
import { matchesReviewedWorktree } from './story-acceptance.mjs';

export const DEFAULT_ITEM_PRIORITY = "low";

export function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}
export function text(value, max) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    fail(400, `Text is required and must be ${max} characters or fewer.`);
  return value.trim();
}
export function draft(value) {
  const title = text(value.title, 200);
  if (typeof value.description !== "string" || value.description.length > 20000)
    fail(400, "Description must be 20,000 characters or fewer.");
  if (
    !["idea", "feature", "bug", "task"].includes(value.type) ||
    !["low", "medium", "high", "urgent"].includes(value.priority) ||
    !["ideas", "brainstorm", "todo", "in_progress", "testing", "done"].includes(value.status)
  )
    fail(400, "Choose a valid type, priority and status.");
  const next_actor = value.next_actor ?? null;
  const next_action = value.next_action ?? "";
  const criteria = value.acceptance_criteria ?? [];
  if (next_actor !== null && !["user", "codex"].includes(next_actor)) fail(400, "Choose Me, Codex or Unassigned for the next action.");
  if (typeof next_action !== "string" || next_action.length > 2000) fail(400, "Next action must be 2,000 characters or fewer.");
  if (!Array.isArray(criteria) || criteria.length > 50) fail(400, "Use up to 50 acceptance criteria.");
  const acceptance_criteria = criteria.map(entry => {
    if (!entry || typeof entry.completed !== "boolean") fail(400, "Each acceptance criterion needs text and a checked state.");
    if (entry.checked_by != null && !['user', 'codex'].includes(entry.checked_by)) fail(400, 'Choose a valid checklist actor.');
    return { text: text(entry.text, 500), completed: entry.completed,
      ...(entry.completed && entry.checked_by ? { checked_by: entry.checked_by } : {}) };
  });
  return {
    title,
    description: value.description,
    type: value.type,
    priority: value.priority,
    status: value.status,
    next_actor,
    next_action: next_action.trim(),
    acceptance_criteria,
  };
}

const itemContextIds = `(select json_group_array(context_item_id order by context_item_id)
  from context_stories where item_id=i.id) as context_story_ids`;
const releasePublication = `select 1 from release_stories where acceptance_id=i.acceptance_id`;
const itemPublicationFields = `exists (${releasePublication}) as published,
  exists (${releasePublication} and json_extract(snapshot, '$.milestone.id') is not null) as published_with_milestone`;
const parseItem = row => ({
  ...row,
  published: Boolean(row.published),
  published_with_milestone: Boolean(row.published_with_milestone),
  acceptance_criteria: JSON.parse(row.acceptance_criteria),
  ...(row.context_story_ids === undefined ? {} : { context_story_ids: JSON.parse(row.context_story_ids) }),
});

/** Shared persistence operations for browser requests and project-scoped MCP tools. */
const projectQuery = `select p.*, r.mode as repository_mode,
  case when o.legacy then 'locked' when o.editing_details then 'details' when o.step='codex' and r.choosing then 'repository' else o.step end as onboarding,
  case when o.editing_details then (select cwd from codex_projects where project_id=p.id) end as setup_folder
  from projects p left join project_onboarding o on o.project_id=p.id left join project_repositories r on r.project_id=p.id`;

export class Workspace {
  changes = new EventEmitter();
  constructor(db) {
    this.db = db;
  }
  storyViews(userId, projectId) {
    this.project(projectId, userId);
    return this.db.prepare('select item_id,opened_at from story_views where user_id=? and project_id=? order by sequence desc limit 10').all(userId, projectId);
  }
  recordStoryView(userId, projectId, itemId) {
    if (typeof itemId !== 'string' || !itemId.trim()) fail(400, 'Story ID is required.');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.project(projectId, userId);
      const item = this.item(itemId, userId);
      if (item.project_id !== projectId) fail(404, 'Story not found.');
      this.db.prepare('insert into story_views(user_id,project_id,item_id,opened_at) values(?,?,?,?)').run(userId, projectId, itemId, new Date().toISOString());
      this.db.prepare('delete from story_views where user_id=? and project_id=? and sequence not in (select sequence from story_views where user_id=? and project_id=? order by sequence desc limit 10)').run(userId, projectId, userId, projectId);
      this.db.exec('COMMIT');
      return null;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  // Synchronous transaction: writer attribution cannot leak to another request
  // or survive a rejected write. Triggers default external writes to System.
  asActor(actor, run, actorId = null) {
    if (this.activityTransaction) return run();
    this.db.exec("BEGIN IMMEDIATE");
    this.activityTransaction = true;
    try {
      this.db.prepare("update activity_context set actor=?,actor_id=? where id=1").run(actor, actorId);
      const result = run();
      this.db.exec("update activity_context set actor='system',actor_id=null where id=1; COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    } finally {
      this.activityTransaction = false;
    }
  }
  activity(userId, itemId, viewer = "user") {
    this.item(itemId, userId);
    return this.db.prepare("select * from item_activity where item_id=? and kind<>'note_edited' and (field is null or field<>'next_action') and (kind<>'note_deleted' or (actor_id=? and actor=?)) order by created_at,sequence").all(itemId, userId, viewer)
      .map(row => ({ ...row, old_value: JSON.parse(row.old_value), new_value: JSON.parse(row.new_value) }));
  }
  deleteActivity(userId, itemId, id) {
    return this.asActor("user", () => {
      this.item(itemId, userId);
      const result = this.db.prepare("delete from item_activity where id=? and item_id=? and kind='note_deleted' and actor='user' and actor_id=?")
        .run(id, itemId, userId);
      if (!result.changes) fail(404, "Removed-note history not found.");
      return null;
    }, userId);
  }
  project(id, userId) {
    const value = this.db
      .prepare(projectQuery + " where p.id=? and p.owner_id=?")
      .get(id, userId);
    if (!value) fail(404, "Project not found.");
    return value;
  }
  item(id, userId) {
    const value = this.db
      .prepare(
        `select i.*, ${itemPublicationFields} from items i
          join projects p on p.id=i.project_id where i.id=? and p.owner_id=?`,
      )
      .get(id, userId);
    if (!value) fail(404, "Item not found.");
    if (this.project(value.project_id, userId).onboarding) fail(409, 'Connect AI before opening stories.');
    return parseItem(value);
  }
  projects(userId) {
    return this.db
      .prepare(
        projectQuery + " where p.owner_id=? order by p.created_at,p.rowid",
      )
      .all(userId);
  }
  createProject(userId, name, cwd) {
    const id = randomUUID();
    this.db.exec('savepoint create_project');
    try {
      this.db.prepare("insert into projects values (?,?,?,?)")
        .run(id, userId, text(name, 80), new Date().toISOString());
      this.db.prepare("insert into project_onboarding(project_id,step,legacy) values (?,?,?)").run(id, cwd ? "codex" : "connect", cwd ? 0 : 1);
      if (cwd) this.db.prepare('insert into codex_projects(project_id,cwd) values (?,?)').run(id, cwd);
      if (cwd) this.db.prepare('insert into project_repositories(project_id,choosing) values(?,1)').run(id);
      const project = this.project(id, userId);
      this.db.exec('release create_project');
      return project;
    } catch (error) {
      this.db.exec('rollback to create_project; release create_project');
      throw error;
    }
  }
  renameProject(userId, id, name) {
    this.project(id, userId);
    this.db
      .prepare("update projects set name=? where id=?")
      .run(text(name, 80), id);
    return this.project(id, userId);
  }
  deleteProject(userId, id) {
    return this.asActor('user', () => {
      this.project(id, userId);
      if (this.db.prepare(`select 1 from items i where i.project_id=? and
        (exists(select 1 from integrated_stories s where s.item_id=i.id)
          or exists(select 1 from integration_acceptances a where a.item_id=i.id))
        union all select 1 from release_drafts where project_id=? and confirmed_notes is not null`).get(id, id))
        fail(409, 'This project has unpublished integration work or a pending release. Resolve it before deleting the project.');
      this.db.prepare("delete from projects where id=?").run(id);
      return null;
    }, userId);
  }
  items(userId, projectId, includeContext = false) {
    if (this.project(projectId, userId).onboarding) return [];
    return this.db
      .prepare(
        `select i.*, ${itemPublicationFields}
          ${includeContext ? `, ${itemContextIds}` : ''} from items i
          where i.project_id=? order by i.lane_position,i.created_at,i.rowid`,
      )
      .all(projectId)
      .map(parseItem);
  }
  withContextStoryIds(item) {
    const context_story_ids = this.db.prepare('select context_item_id from context_stories where item_id=? order by context_item_id')
      .all(item.id).map(row => row.context_item_id);
    return { ...item, context_story_ids };
  }
  setContextStory(userId, itemId, contextItemId, linked) {
    return this.asActor('user', () => {
      const item = this.item(itemId, userId);
      this.writeContextStory(userId, item, contextItemId, linked);
      return this.withContextStoryIds(item);
    }, userId);
  }
  writeContextStory(userId, item, contextItemId, linked) {
    const context = this.item(contextItemId, userId);
    if (item.id === context.id) fail(400, 'A story cannot link to itself.');
    if (item.project_id !== context.project_id) fail(404, 'Context story not found in this project.');
    if (linked) {
      this.db.prepare(`insert into context_stories(project_id,item_id,context_item_id) values(?,?,?)
        on conflict(item_id,context_item_id) do nothing`).run(item.project_id, item.id, contextItemId);
    } else {
      this.db.prepare('delete from context_stories where item_id=? and context_item_id=?').run(item.id, contextItemId);
    }
  }
  contextStories(userId, itemId) {
    this.item(itemId, userId);
    return this.db.prepare(`select i.card_number,i.title,i.status,i.description,i.acceptance_criteria
      from context_stories c join items i on i.id=c.context_item_id
      where c.item_id=? order by i.card_number`).all(itemId)
      .map(row => ({ ...row, acceptance_criteria: JSON.parse(row.acceptance_criteria) }));
  }
  saveItem(userId, projectId, value, id, options) {
    return this.asActor("user", () => {
      const item = this.writeItem(userId, projectId, value, id, options);
      if (!id && Object.hasOwn(value, 'context_story_ids')) {
        const ids = value.context_story_ids;
        if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id.trim()))
          fail(400, 'Context story IDs must be a list of story IDs.');
        for (const contextItemId of new Set(ids))
          this.writeContextStory(userId, item, contextItemId, true);
      }
      return item;
    }, userId);
  }
  writeItem(userId, projectId, value, id, { reviewedCommit = false } = {}) {
    const project = this.project(projectId, userId);
    if (project.onboarding) fail(409, 'Finish Connect AI before adding stories.');
    const existing = id ? this.item(id, userId) : null;
    if (existing && existing.project_id !== projectId)
      fail(404, "Item not found in project.");
    const actor = this.activityTransaction ? this.db.prepare('select actor from activity_context where id=1').get()?.actor : 'user';
    const fields = { priority: DEFAULT_ITEM_PRIORITY, ...existing, ...value };
    const v = draft(fields);
    if (existing && existing.status !== 'done' && v.status === 'done' && !reviewedCommit &&
      (existing.accepted_head || this.db.prepare('select 1 from integrated_stories where item_id=?').get(id))) {
      const worktree = this.db.prepare('select * from codex_worktrees where item_id=?').get(id);
      if (!matchesReviewedWorktree(worktree, existing))
        fail(409, 'DevPilot could not verify that this story matches its last accepted commit. Open the story, prepare the correction or revert, then test and accept it before marking Done.');
    }
    // Preserve stored legacy titles verbatim on unrelated edits.
    v.title = existing && (fields.title === existing.title || v.title === existing.title)
      ? existing.title
      : text(v.title.replace(/^./u, first => first.toUpperCase()), 200);
    const previous = existing?.acceptance_criteria ?? [];
    v.acceptance_criteria = v.acceptance_criteria.map((entry, index) => {
      const old = previous.find(candidate => candidate.text === entry.text)
        ?? (previous[index] && !v.acceptance_criteria.some(candidate => candidate.text === previous[index].text) ? previous[index] : undefined);
      const checked_by = entry.completed
        ? (old?.completed ? old.checked_by : actor === 'codex' ? 'codex' : 'user')
        : undefined;
      return { text: entry.text, completed: entry.completed, ...(checked_by ? { checked_by } : {}) };
    });
    const now = new Date().toISOString();
    const itemId = id ?? randomUUID();
    if (Object.hasOwn(value, 'milestone_id') && value.milestone_id != null &&
      (typeof value.milestone_id !== 'string' || !this.db.prepare('select id from milestones where id=? and project_id=?').get(value.milestone_id, projectId)))
      fail(404, 'Milestone not found in this project.');
    if (id)
      this.db
        .prepare(
          "update items set title=?,description=?,type=?,priority=?,status=?,next_actor=?,next_action=?,acceptance_criteria=?,updated_at=? where id=?",
        )
        .run(v.title, v.description, v.type, v.priority, v.status, v.next_actor, v.next_action, JSON.stringify(v.acceptance_criteria), now, id);
    else
      this.db
        .prepare("insert into items (id,project_id,title,description,type,priority,status,archived_at,created_at,updated_at,next_actor,next_action,acceptance_criteria) values (?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(
          itemId,
          projectId,
          v.title,
          v.description,
          v.type,
          v.priority,
          v.status,
          null,
          now,
          now,
          v.next_actor,
          v.next_action,
          JSON.stringify(v.acceptance_criteria),
        );
    if (!id) {
      const content = [v.description, ...v.acceptance_criteria.map(entry => entry.text)].join('\n');
      for (const match of content.matchAll(/!\[[^\]\r\n]*\]\(\/api\/note-images\/([a-f0-9-]{36})\)/g))
        this.db.prepare('update card_images set item_id=? where id=? and project_id=? and item_id is null').run(itemId, match[1], projectId);
    }
    if (Object.hasOwn(value, 'milestone_id'))
      this.db.prepare('update items set milestone_id=? where id=?').run(value.milestone_id ?? null, itemId);
    const item = this.item(itemId, userId);
    return item;
  }
  archiveItem(userId, id, archived) {
    return this.asActor("user", () => this.writeArchive(userId, id, archived), userId);
  }
  deleteItem(userId, id) {
    return this.asActor("user", () => {
      const item = this.item(id, userId);
      if (!item.archived_at) fail(400, "Archive this story before permanently deleting it.");
      if (this.db.prepare('select 1 from integrated_stories where item_id=? union all select 1 from integration_acceptances where item_id=?').get(id, id))
        fail(409, 'This story has unpublished changes in project integration. Review any correction or revert, then publish before deleting it.');
      this.db.prepare("delete from items where id=? and archived_at is not null").run(id);
      // Stream payloads are retained independently of foreign-key cascades.
      this.db.prepare("delete from note_events where item_id=?").run(id);
      return null;
    }, userId);
  }
  writeArchive(userId, id, archived) {
    this.item(id, userId);
    if (typeof archived !== "boolean")
      fail(400, "Archive must be true or false.");
    const now = new Date().toISOString();
    this.db
      .prepare("update items set archived_at=?,updated_at=? where id=?")
      .run(archived ? now : null, now, id);
    const item = this.item(id, userId);
    return item;
  }
  notes(userId, itemId) {
    this.item(itemId, userId);
    return this.db
      .prepare("select notes.*, (select id from brainstorm_threads where note_id=notes.id) as brainstorm_thread_id from notes where item_id=? order by created_at,rowid")
      .all(itemId).map(formatLegacyCommandNote);
  }
  addNote(userId, itemId, body, author = "user", images = []) {
    this.item(itemId, userId);
    const attachments = prepareNoteImages(images);
    const noteText = attachments.length && typeof body === 'string' && !body.trim() ? '' : text(body, 10000);
    const content = text(noteText + attachments.map(image => `\n\n![${image.name}](/api/note-images/${image.id})`).join(''), 10000);
    const write = () => {
      const id = randomUUID();
      this.db
        .prepare("insert into notes (id,item_id,body,created_at,author) values (?,?,?,?,?)")
        .run(id, itemId, content, new Date().toISOString(), author);
      for (const image of attachments)
        this.db.prepare('insert into note_images (id,note_id,mime_type,data) values (?,?,?,?)').run(image.id, id, image.mime_type, image.data);
      return this.db.prepare("select * from notes where id=?").get(id);
    };
    return attachments.length ? this.asActor(author, write, userId) : write();
  }
  uploadImages(userId, projectId, value) {
    this.project(projectId, userId);
    const itemId = value.item_id ?? null;
    if (itemId !== null && (typeof itemId !== 'string' || this.item(itemId, userId).project_id !== projectId))
      fail(404, 'Item not found in project.');
    const attachments = prepareNoteImages(value.images);
    return this.asActor('user', () => attachments.map(image => {
      this.db.prepare('insert into card_images(id,project_id,item_id,name,mime_type,data) values(?,?,?,?,?,?)')
        .run(image.id, projectId, itemId, image.name, image.mime_type, image.data);
      return { id: image.id, name: image.name, url: `/api/note-images/${image.id}`, mime_type: image.mime_type, size: image.data.length };
    }), userId);
  }
  noteImage(userId, id) {
    const attachment = this.db.prepare('select * from card_images where id=?').get(id);
    if (attachment) {
      this.project(attachment.project_id, userId);
      if (attachment.item_id) this.item(attachment.item_id, userId);
      return attachment;
    }
    const image = this.db.prepare('select a.*,n.item_id from note_images a join notes n on n.id=a.note_id where a.id=?').get(id);
    if (!image) fail(404, 'Image not found.');
    const item = this.item(image.item_id, userId);
    return { ...image, project_id: item.project_id };
  }
  editableNote(userId, id) {
    const note = this.db.prepare("select * from notes where id=?").get(id);
    if (!note) fail(404, "Note not found.");
    this.item(note.item_id, userId);
    if (note.author !== "user") fail(403, "You can only change your own notes.");
    return note;
  }
  editNote(userId, id, body) {
    return this.asActor("user", () => this.writeNote(userId, id, body), userId);
  }
  writeNote(userId, id, body) {
    this.editableNote(userId, id);
    this.db.prepare("update notes set body=? where id=?").run(text(body, 10000), id);
    return this.db.prepare("select * from notes where id=?").get(id);
  }
  deleteNote(userId, id) {
    return this.asActor("user", () => this.removeNote(userId, id), userId);
  }
  removeNote(userId, id) {
    this.editableNote(userId, id);
    this.db.prepare("delete from notes where id=?").run(id);
    return null;
  }
}
