import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acceptedRef, git } from './card-worktrees.mjs';
import { resolveReleaseConflict } from './release-conflict-run.mjs';
import { fail, text } from './workspace.mjs';

const branch = 'main';
const mainRef = 'refs/heads/main';
const commitOptions = ['-c', 'user.name=DevPilot', '-c', 'user.email=devpilot@local.invalid', '-c', 'commit.gpgsign=false'];
const mergeOptions = [...commitOptions, '-c', 'rerere.enabled=false', 'merge', '--no-edit', '--no-overwrite-ignore'];
const draftRef = token => 'refs/devpilot/releases/' + token;
const conflictedFiles = path => git(path, 'diff', '--name-only', '--diff-filter=U', '-z').split('\0').filter(Boolean);
const localReceiver = 'git -c core.hooksPath=/dev/null -c core.longpaths=true ' +
  '-c receive.denyCurrentBranch=updateInstead -c receive.denyNonFastForwards=true receive-pack';

function ancestor(root, before, after) {
  return !git(root, 'rev-list', '--max-count=1', before, '--not', after);
}

function checkMainCheckout(path, base, head) {
  if (git(path, 'status', '--porcelain'))
    fail(409, 'The main worktree has uncommitted changes. Commit or stash them before publishing.');
  const added = git(path, 'diff', '--name-only', '--no-renames', '--diff-filter=A', '-z', base, head).split('\0').filter(Boolean);
  if (!added.length) return;
  const ignored = git(path, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z')
    .split('\0').filter(Boolean);
  const ignoreCase = git(path, 'config', '--type=bool', '--default=false', 'core.ignoreCase') === 'true';
  const normalize = name => (ignoreCase ? name.toLowerCase() : name).replace(/\/$/, '');
  const paths = ignored.map(normalize);
  const collision = added.find(name => {
    const file = normalize(name);
    return paths.some(path => file === path || file.startsWith(path + '/') || path.startsWith(file + '/'));
  });
  if (collision) fail(409, `Publishing would overwrite ignored work at ${collision}. Move it aside, then retry.`);
}

function storySnapshot(story) {
  return {
    id: story.id, title: story.title, card_number: story.card_number,
    acceptance_id: story.acceptance_id, accepted_at: story.accepted_at,
    milestone: story.milestone_id ? { id: story.milestone_id, name: story.milestone_name } : null,
    head: story.accepted_head,
    dependencies: [...new Set([story.accepted_base, story.accepted_review_base].filter(Boolean))],
  };
}

export class ProjectPlanning {
  recoveries = new Map();
  closing = false;

  constructor(db, workspace, codex) {
    this.db = db;
    this.workspace = workspace;
    this.codex = codex;
  }

  milestone(userId, projectId, value, id) {
    return this.workspace.asActor('user', () => {
      this.workspace.project(projectId, userId);
      if (id) {
        const existing = this.db.prepare('select * from milestones where project_id=? and id=?').get(projectId, id);
        if (!existing) fail(404, 'Milestone not found in this project.');
        if (value.complete === true)
          this.db.prepare('update milestones set completed_at=coalesce(completed_at,?) where id=?').run(new Date().toISOString(), id);
        else
          this.db.prepare('update milestones set name=?,goal=? where id=?').run(text(value.name, 200), text(value.goal, 20000), id);
      } else {
        id = randomUUID();
        this.db.prepare('insert into milestones(id,project_id,name,goal,created_at) values (?,?,?,?,?)')
          .run(id, projectId, text(value.name, 200), text(value.goal, 20000), new Date().toISOString());
      }
      return this.db.prepare('select * from milestones where id=?').get(id);
    }, userId);
  }

  stories(projectId) {
    return this.db.prepare(`select i.id,i.title,i.card_number,i.status,i.archived_at,i.milestone_id,
      m.name as milestone_name,i.acceptance_id,i.accepted_at,i.accepted_head,i.accepted_base,i.accepted_review_base,i.accepted_root,
      rs.release_id as release_id,w.item_id is not null as has_worktree
      from items i left join milestones m on m.id=i.milestone_id
      left join release_stories rs on rs.acceptance_id=i.acceptance_id
      left join codex_worktrees w on w.item_id=i.id
        and (select workspace_mode from codex_runs where item_id=i.id order by rowid desc limit 1) is not 'direct'
      where i.project_id=?
      order by i.lane_position,i.created_at,i.rowid`).all(projectId);
  }

  release(id) {
    const release = this.db.prepare(`select id,number,branch,commit_hash as "commit",notes,published_at
      from project_releases where id=?`).get(id);
    return { ...release, stories: this.db.prepare('select snapshot from release_stories where release_id=? order by position')
      .all(id).map(row => JSON.parse(row.snapshot)) };
  }

  read(userId, projectId, recover = true) {
    this.workspace.project(projectId, userId);
    let recoveryProblem;
    try { if (recover) this.recover(projectId); }
    catch (error) { recoveryProblem = error.message; }
    const milestones = this.milestones(userId, projectId);
    const releases = this.db.prepare('select id from project_releases where project_id=? order by number desc')
      .all(projectId).map(row => this.release(row.id));
    const stories = this.stories(projectId).map(story => ({
      ...storySnapshot(story), status: story.status, archived_at: story.archived_at, release_id: story.release_id,
    }));
    const row = recover ? this.draft(projectId) : null;
    const draft = row ? JSON.parse(row.snapshot).draft : null;
    return { milestones, stories, releases, draft: recoveryProblem && draft
      ? { ...draft, ready: false, problem: recoveryProblem } : draft };
  }

  milestones(userId, projectId) {
    this.workspace.project(projectId, userId);
    return this.db.prepare('select * from milestones where project_id=? order by created_at,id').all(projectId);
  }

  commit(userId, projectId, releaseId) {
    this.workspace.project(projectId, userId);
    const row = this.db.prepare('select root,commit_hash from project_releases where id=? and project_id=?')
      .get(releaseId, projectId);
    if (!row) fail(404, 'Release not found in this project.');
    return {
      subject: git(row.root, 'show', '-s', '--format=%s', row.commit_hash),
      summary: git(row.root, 'show', '--no-patch', '--format=fuller', row.commit_hash),
    };
  }

  batch(projectId) {
    const stories = this.stories(projectId);
    const eligible = stories.filter(story => story.status === 'done' && !story.release_id);
    return {
      source: eligible.map(story => ({
        ...storySnapshot(story), root: story.accepted_root, needs_acceptance: !!story.has_worktree && !story.accepted_head,
      })),
      in_progress: stories.filter(story => story.status === 'in_progress' && !story.archived_at).length,
    };
  }

  target(root) {
    const base = git(root, 'rev-parse', '--verify', mainRef);
    const worktree = git(root, 'worktree', 'list', '--porcelain', '-z').split('\0\0')
      .map(entry => entry.split('\0')).find(entry => entry.includes('branch ' + mainRef));
    return { base, path: worktree ? worktree[0].slice('worktree '.length) : null };
  }

  candidate(root, base) {
    const parent = mkdtempSync(join(tmpdir(), 'devpilot-release-'));
    const path = join(parent, 'batch');
    try {
      git(root, 'worktree', 'add', '--detach', path, base);
    } catch (error) {
      rmdirSync(parent);
      throw error;
    }
    return { path, close: () => {
      git(root, 'worktree', 'remove', '--force', path);
      rmdirSync(parent);
    } };
  }

  combine(path, stories, token, resuming = false) {
    let head = git(path, 'rev-parse', 'HEAD');
    const pending = stories.filter(story => story.head && (!resuming || !ancestor(path, story.head, head)));
    while (pending.length) {
      const index = pending.findIndex(story => story.dependencies.every(dependency => ancestor(path, dependency, head)));
      if (index === -1) {
        const story = pending[0];
        return { conflict: { story_id: story.id, problem: 'This story depends on commits outside main and the accepted batch.', files: [] } };
      }
      const [story] = pending.splice(index, 1);
      try {
        git(path, ...mergeOptions, story.head);
        head = git(path, 'rev-parse', 'HEAD');
      } catch (error) {
        const files = conflictedFiles(path);
        const conflict = { story_id: story.id, problem: files.length ? 'Combined changes conflict.' : error.message, files };
        if (files.length) conflict.review_ref = draftRef(token);
        return { conflict, checkpoint: files.length ? head : null };
      }
    }
    git(path, ...commitOptions, 'commit', '--allow-empty', '-m',
      `Publish ${stories.length} DevPilot ${stories.length === 1 ? 'story' : 'stories'}`, '-m', 'DevPilot release ' + token);
    return { head: git(path, 'rev-parse', 'HEAD') };
  }

  preview(userId, projectId) {
    this.workspace.project(projectId, userId);
    this.requireIdle(projectId);
    this.recover(projectId);
    const token = randomUUID();
    const { source, in_progress } = this.batch(projectId);
    let root = this.codex.config(userId, projectId).cwd || null;
    let base = null, head = null, problem = null, conflict = null;
    try {
      if (!root) fail(409, 'Set the project’s local Git folder before publishing.');
      root = realpathSync(git(root, 'rev-parse', '--show-toplevel'));
      base = this.target(root).base;
    } catch (error) { problem = error.message; }

    const stories = source.map(({ root: acceptedRoot, needs_acceptance, ...story }) => {
      const readiness = needs_acceptance ? 'Reopen this story and accept a prepared version.'
        : story.head && root !== acceptedRoot ? 'The accepted commit belongs to another repository.'
        : story.head ? 'Accepted commit ready' : 'No managed code changes';
      return { ...story, readiness, ready: !needs_acceptance && (!story.head || root === acceptedRoot) };
    });
    if (!problem && stories.length && stories.every(story => story.ready)) {
      try {
        const candidate = this.candidate(root, base);
        let result;
        try { result = this.combine(candidate.path, stories, token); }
        finally { candidate.close(); }
        if (result.head || result.checkpoint) git(root, 'update-ref', draftRef(token), result.head || result.checkpoint);
        head = result.head ?? null;
        conflict = result.conflict ?? null;
      } catch (error) { problem = error.message; }
    }
    const draft = { token, branch, stories, in_progress, ready: !!head, problem, conflict,
      notes: stories.map(story => '- ' + story.title.replace(/\s+/g, ' ')).join('\n') };
    const previous = this.workspace.asActor('user', () => {
      this.recover(projectId);
      const row = this.draft(projectId);
      this.db.prepare(`insert into release_drafts(project_id,token,root,base,head,snapshot)
        values (?,?,?,?,?,?) on conflict(project_id) do update set
        token=excluded.token,root=excluded.root,base=excluded.base,head=excluded.head,snapshot=excluded.snapshot,
        confirmed_notes=null,confirmed_at=null`)
        .run(projectId, token, root, base, head, JSON.stringify({ source, draft }));
      return row;
    }, userId);
    this.dropRef(previous);
    return draft;
  }

  draft(projectId) {
    return this.db.prepare('select * from release_drafts where project_id=?').get(projectId);
  }

  cancel(userId, projectId, token) {
    this.workspace.project(projectId, userId);
    this.requireIdle(projectId);
    const row = this.workspace.asActor('user', () => {
      this.recover(projectId);
      const current = this.draft(projectId);
      if (current?.token !== token) return null;
      this.db.prepare('delete from release_drafts where project_id=?').run(projectId);
      return current;
    }, userId);
    this.dropRef(row);
    return null;
  }

  requireIdle(projectId) {
    if (this.recoveries.has(projectId)) fail(409, 'Wait for Codex recovery to finish or cancel it first.');
  }

  async resolveConflict(userId, projectId, token, signal) {
    this.workspace.project(projectId, userId);
    if (this.closing) fail(503, 'Release recovery is shutting down.');
    this.requireIdle(projectId);
    const row = this.draft(projectId);
    if (row?.token !== token || row.head) fail(409, 'Review the current release conflict before starting Codex.');
    const { source, draft } = JSON.parse(row.snapshot);
    const conflict = draft.conflict;
    if (!conflict?.review_ref || !conflict.files.length) fail(409, 'There is no combined merge conflict to resolve.');
    const story = draft.stories.find(story => story.id === conflict.story_id);
    const validate = () => {
      const { cwd } = this.codex.config(userId, projectId);
      if (!cwd || realpathSync(git(cwd, 'rev-parse', '--show-toplevel')) !== row.root ||
        this.target(row.root).base !== row.base || JSON.stringify(this.batch(projectId).source) !== JSON.stringify(source))
        fail(409, 'Main, the project folder, or the release batch changed. Refresh the batch before retrying.');
    };
    validate();
    const controller = new AbortController();
    const active = { token, controller, done: null };
    const combinedSignal = AbortSignal.any([signal, controller.signal]);
    this.recoveries.set(projectId, active);
    active.done = (async () => {
      const checkpoint = git(row.root, 'rev-parse', '--verify', draftRef(token));
      const candidate = this.candidate(row.root, checkpoint);
      const { path } = candidate;
      let next;
      try {
        try { git(path, ...mergeOptions, story.head); }
        catch (error) { if (!conflictedFiles(path).length) throw error; }
        const files = conflictedFiles(path);
        if (JSON.stringify(files) !== JSON.stringify(conflict.files))
          fail(409, 'The conflict changed. Refresh the batch before retrying.');
        const index = git(path, 'ls-files', '--stage', '-z');
        const { model } = this.codex.projectModel(userId, projectId);
        await resolveReleaseConflict(this.codex.command, path, model, {
          base: row.base, checkpoint, conflict, stories: draft.stories.filter(story => story.head).map(story => {
            const item = this.workspace.item(story.id, userId);
            return { id: story.id, card_number: story.card_number, title: story.title, head: story.head,
              description: item.description, acceptance_criteria: item.acceptance_criteria,
              notes: this.workspace.notes(userId, story.id).map(({ author, body }) => ({ author, body })) };
          }),
        }, combinedSignal);
        combinedSignal.throwIfAborted();
        validate();
        if (git(path, 'rev-parse', 'HEAD') !== checkpoint || git(path, 'rev-parse', 'MERGE_HEAD') !== story.head ||
          git(path, 'ls-files', '--stage', '-z') !== index)
          fail(409, 'Codex changed the merge state. Review the conflict and retry.');
        git(path, '--literal-pathspecs', 'add', '-A', '--', ...files);
        if (conflictedFiles(path).length) fail(409, 'Some release conflicts remain unresolved.');
        try {
          git(path, '--literal-pathspecs', '-c', 'core.whitespace=-blank-at-eol,-blank-at-eof,-space-before-tab',
            'diff', '--cached', '--check', '--', ...files);
        } catch { fail(409, 'Codex left conflict markers in the candidate. Review the conflict and retry.'); }
        git(path, ...commitOptions, 'commit', '--no-edit');
        if (git(path, 'status', '--porcelain'))
          fail(409, 'Codex left extra changes in the candidate. Review the conflict and retry.');
        next = this.combine(path, draft.stories, token, true);
      } finally { candidate.close(); }
      const updated = { ...draft, ready: !!next.head, conflict: next.conflict ?? null };
      if (next.head || next.checkpoint) git(row.root, 'update-ref', draftRef(token), next.head || next.checkpoint, checkpoint);
      this.db.prepare('update release_drafts set head=?,snapshot=? where project_id=? and token=?')
        .run(next.head ?? null, JSON.stringify({ source, draft: updated }), projectId, token);
      if (!next.head && !next.checkpoint) this.dropRef(row);
      return updated;
    })();
    try { return await active.done; }
    catch (error) {
      if (combinedSignal.aborted) return draft;
      fail(409, error.message);
    } finally { this.recoveries.delete(projectId); }
  }

  async cancelRecovery(userId, projectId, token) {
    this.workspace.project(projectId, userId);
    const active = this.recoveries.get(projectId);
    if (active?.token === token) {
      active.controller.abort();
      await active.done.catch(() => {});
    }
    return null;
  }

  async close() {
    this.closing = true;
    const active = [...this.recoveries.values()];
    for (const run of active) run.controller.abort();
    await Promise.allSettled(active.map(run => run.done));
  }

  dropRef(row) {
    if (!row?.root || !(row.head || JSON.parse(row.snapshot).draft.conflict?.review_ref)) return;
    try { git(row.root, 'update-ref', '-d', draftRef(row.token)); } catch { /* The checkout can be moved or removed. */ }
  }

  recover(projectId) {
    if (this.draft(projectId)?.confirmed_notes == null) return;
    const recovered = this.workspace.asActor('user', () => {
      const row = this.draft(projectId);
      if (row?.confirmed_notes == null) return null;
      let applied;
      try { applied = ancestor(row.root, row.head, this.target(row.root).base); }
      catch { fail(409, 'Restore the previous release repository and its main branch to check the pending publication.'); }
      if (applied) {
        this.record(projectId, row);
        return row;
      }
      return null;
    });
    if (recovered) this.cleanupPublished(recovered);
  }

  cleanupPublished(row) {
    this.dropRef(row);
    for (const story of JSON.parse(row.snapshot).draft.stories) {
      if (!story.head) continue;
      try { git(row.root, 'update-ref', '-d', acceptedRef(story.id), story.head); }
      catch { /* A newer acceptance may have replaced the ref. */ }
    }
  }

  record(projectId, row) {
    const { draft } = JSON.parse(row.snapshot);
    this.workspace.asActor('user', () => {
      this.db.prepare(`insert into project_releases(id,project_id,number,branch,commit_hash,root,notes,published_at)
        select ?,?,coalesce(max(number),0)+1,?,?,?,?,? from project_releases where project_id=?`)
        .run(row.token, projectId, branch, row.head, row.root, row.confirmed_notes, row.confirmed_at, projectId);
      const insert = this.db.prepare('insert into release_stories(release_id,position,acceptance_id,snapshot) values (?,?,?,?)');
      const markMerged = this.db.prepare("update codex_worktrees set status='merged' where item_id=? and root=? and review_head=? and status='accepted'");
      draft.stories.forEach(({ ready, readiness, ...story }, position) => {
        insert.run(row.token, position, story.acceptance_id, JSON.stringify(story));
        if (story.head) markMerged.run(story.id, row.root, story.head);
      });
      this.db.prepare('delete from release_drafts where token=?').run(row.token);
    });
    return this.release(row.token);
  }

  publish(userId, projectId, value) {
    this.workspace.project(projectId, userId);
    this.recover(projectId);
    if (typeof value.token !== 'string') fail(400, 'Review a release preview before publishing.');
    if (this.db.prepare('select id from project_releases where id=? and project_id=?').get(value.token, projectId))
      return this.release(value.token);
    const row = this.draft(projectId);
    if (!row?.head || value.token !== row.token) fail(409, 'Refresh and review the release batch before publishing.');
    const { source } = JSON.parse(row.snapshot);
    if (JSON.stringify(source) !== JSON.stringify(this.batch(projectId).source))
      fail(409, 'The release batch changed. Refresh and review it before publishing.');
    const validateTarget = () => {
      const folder = this.codex.config(userId, projectId).cwd;
      if (!folder || realpathSync(git(folder, 'rev-parse', '--show-toplevel')) !== row.root)
        fail(409, 'The project folder changed. Refresh and review the batch.');
      const { base, path } = this.target(row.root);
      if (row.base !== base) fail(409, 'Main changed. Refresh and review the batch before publishing.');
      if (path) checkMainCheckout(path, base, row.head);
    };
    validateTarget();
    const notes = value.notes;
    if (typeof notes !== 'string' || notes.length > 20000) fail(400, 'Use up to 20,000 characters for release notes.');
    // Persist intent before Git. If the process stops after the fast-forward,
    // the next read records the already-published batch from the same snapshot.
    this.db.prepare('update release_drafts set confirmed_notes=?,confirmed_at=? where token=? and confirmed_notes is null')
      .run(notes, new Date().toISOString(), row.token);
    const release = this.workspace.asActor('user', () => {
      if (this.db.prepare('select id from project_releases where id=? and project_id=?').get(row.token, projectId))
        return this.release(row.token);
      const confirmed = this.draft(projectId);
      if (confirmed?.token !== row.token || confirmed.confirmed_notes !== notes ||
        JSON.stringify(source) !== JSON.stringify(this.batch(projectId).source))
        fail(409, 'The release batch changed. Refresh and review it before publishing.');
      validateTarget();
      if (!ancestor(row.root, row.base, row.head))
        fail(409, 'The release is not a fast-forward of main. Prepare the batch again.');
      // Send directly to this repository, bypassing remote URL configuration. Git
      // leases the exact ref and updates a clean checkout of main when present.
      git(row.root, '-c', 'protocol.allow=never', '-c', 'protocol.file.allow=always',
        'send-pack', '--no-signed', `--receive-pack=${localReceiver}`,
        `--force-with-lease=${mainRef}:${row.base}`, '--', row.root, `${row.head}:${mainRef}`);
      if (!ancestor(row.root, row.head, git(row.root, 'rev-parse', mainRef)))
        fail(409, 'Main changed during publication. Refresh and review the batch.');
      return this.record(projectId, confirmed);
    });
    this.cleanupPublished(row);
    return release;
  }
}
