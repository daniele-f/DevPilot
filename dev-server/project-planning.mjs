import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { acceptedRef, git } from './card-worktrees.mjs';
import { acceptedIn, advanceIntegration, ancestor, checkCheckout, checkoutAlreadyAt, checkoutOf, integrationHead, integrationRef,
  mainRef, refHead, repositoryKey, restorePartialCheckout, syncIntegrated, updateCheckouts } from './project-integration.mjs';
import { fail, text } from './workspace.mjs';

const branch = 'main';
const commitOptions = ['-c', 'user.name=DevPilot', '-c', 'user.email=devpilot@local.invalid', '-c', 'commit.gpgsign=false'];
const draftRef = token => 'refs/devpilot/releases/' + token;
const publishedRef = token => 'refs/devpilot/published/' + token;

function versionParts(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    fail(409, 'Use a major.minor.patch version in the DevPilot package manifest before preparing the release.');
  const parts = version.split('.').map(Number);
  if (!parts.every(Number.isSafeInteger)) fail(409, 'A release version component is too large.');
  return parts;
}

function prepareVersion(path, previousVersion) {
  const manifestPath = join(path, 'package.json');
  const lockPath = join(path, 'package-lock.json');
  // Match the DevPilot application in the combined tree, including forks and local clones.
  let manifest;
  if (lstatSync(manifestPath, { throwIfNoEntry: false })?.isFile()) {
    const markers = ['dev-server/project-planning.mjs', 'scripts/verify-production.mjs'];
    const tracked = git(path, 'ls-files', '-z', '--', ...markers).split('\0');
    if (markers.every(file => tracked.includes(file))) {
      const candidate = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (candidate?.name === 'devpilot') manifest = candidate;
    }
  }

  let parts = previousVersion ? versionParts(previousVersion) : null;
  if (manifest) {
    const packageParts = versionParts(manifest.version);
    const difference = parts?.findIndex((part, index) => part !== packageParts[index]);
    if (!parts || (difference >= 0 && packageParts[difference] > parts[difference])) parts = packageParts;
  }
  if (!parts) return '0.1.0';
  if (!Number.isSafeInteger(++parts[2])) fail(409, 'The patch version cannot be incremented.');
  const version = parts.join('.');

  if (manifest) {
    if (!lstatSync(lockPath, { throwIfNoEntry: false })?.isFile())
      fail(409, 'Restore DevPilot’s package-lock.json before preparing the release.');
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
    if (lock?.name !== manifest.name || lock.packages?.['']?.name !== manifest.name)
      fail(409, 'Regenerate DevPilot’s package-lock.json before preparing the release.');
    manifest.version = lock.version = lock.packages[''].version = version;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
    git(path, 'add', '--', 'package.json', 'package-lock.json');
  }
  return version;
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
  constructor(db, workspace, codex) {
    this.db = db;
    this.workspace = workspace;
    this.codex = codex;
    codex.planning = this;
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
      rs.release_id as release_id,w.item_id is not null as has_worktree,
      i.accepted_target_item_id as target_item_id
      from items i left join milestones m on m.id=i.milestone_id
      left join release_stories rs on rs.acceptance_id=i.acceptance_id
      left join codex_worktrees w on w.item_id=i.id
        and (select workspace_mode from codex_runs where item_id=i.id order by rowid desc limit 1) is not 'direct'
      where i.project_id=?
      order by i.lane_position,i.created_at,i.rowid`).all(projectId);
  }

  release(id) {
    const release = this.db.prepare(`select id,number,version,branch,commit_hash as "commit",notes,published_at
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
    const draft = row ? { version: null, ...JSON.parse(row.snapshot).draft } : null;
    const problem = recoveryProblem || (draft?.ready && !draft.version ? 'Refresh the batch to assign a release version.' : null);
    return { milestones, stories, releases, draft: problem && draft ? { ...draft, ready: false, problem } : draft };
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
        target_item_id: story.target_item_id,
      })),
      in_progress: stories.filter(story => story.status === 'in_progress' && !story.archived_at).length,
    };
  }

  integrationProblem(projectId, root, integration) {
    const tracked = this.db.prepare(`select i.title,i.status,i.acceptance_id,s.root,s.head,s.acceptance_id as integrated_id
      from integrated_stories s join items i on i.id=s.item_id where i.project_id=? order by i.card_number`).all(projectId);
    for (const story of tracked) {
      if (story.root !== root || !ancestor(root, story.head, integration))
        return `Restore the integration history for “${story.title}” before preparing a release.`;
      if (story.status !== 'done' || story.acceptance_id !== story.integrated_id)
        return `Review and accept a correction or revert in “${story.title}” before preparing a release.`;
    }
    return null;
  }

  migrationReview(item, card, base) {
    if (card.migration_review) {
      const review = JSON.parse(card.migration_review);
      try {
        this.validateMigration(item, card, base, review);
        return review;
      } catch (error) {
        const mergeHead = git(card.path, 'rev-parse', '--path-format=absolute', '--git-path', 'MERGE_HEAD');
        if (existsSync(mergeHead) || ancestor(card.root, review.parent, git(card.path, 'rev-parse', 'HEAD'))) throw error;
        // The user backed out of the obsolete merge. A new draft can supply
        // the next parent without changing the branch or working files here.
        this.db.prepare('update codex_worktrees set migration_review=null where item_id=?').run(item.id);
      }
    }
    const row = this.draft(item.project_id);
    if (row?.root !== card.root) return null;
    const { integration, draft, migration } = JSON.parse(row.snapshot);
    if (!migration || !draft.conflict?.review_ref || draft.conflict.story_id !== item.id) return null;
    const review = { base: integration, main: row.base, parent: refHead(row.root, draft.conflict.review_ref), stories: migration };
    this.validateMigration(item, card, base, review);
    return review;
  }

  validateMigration(item, card, base, review) {
    const main = refHead(card.root, mainRef);
    if (!review.parent || !main || !ancestor(card.root, review.main, main) || !ancestor(card.root, review.base, base))
      fail(409, 'The migration parent changed. Review the migration changes in the story worktree before preparing again.');
    const current = new Map(this.batch(item.project_id).source.map(story => [story.id, story.acceptance_id]));
    if (review.stories.some(story => current.get(story.id) !== story.acceptance_id && !ancestor(card.root, story.head, base)))
      fail(409, 'The migration batch changed. Accept the corrected prerequisite stories before preparing this story again.');
  }

  reconcile(root, integration, base, path) {
    if (ancestor(root, base, integration)) return { head: integration };
    if (ancestor(root, integration, base)) return { head: base };
    if (path) {
      if (repositoryKey(path) !== repositoryKey(root)) fail(409, 'The reconciliation worktree belongs to another repository.');
      const head = git(path, 'rev-parse', 'HEAD');
      if (ancestor(root, base, head) && ancestor(root, integration, head) && !git(path, 'status', '--porcelain'))
        return { head, path };
      return { path };
    }
    const parent = mkdtempSync(join(tmpdir(), 'devpilot-reconcile-'));
    path = join(parent, 'main');
    let keep = false;
    let added = false;
    try {
      git(root, 'worktree', 'add', '--detach', path, integration);
      added = true;
      try { git(path, ...commitOptions, 'merge', '--no-edit', '--no-overwrite-ignore', base); }
      catch (error) {
        if (!git(path, 'diff', '--name-only', '--diff-filter=U')) throw error;
        keep = true;
        return { path };
      }
      return { head: git(path, 'rev-parse', 'HEAD') };
    } finally {
      if (!keep) {
        if (added) git(root, 'worktree', 'remove', '--force', path);
        rmdirSync(parent);
      }
    }
  }

  combine(root, base, stories, token, previousVersion) {
    const parent = mkdtempSync(join(tmpdir(), 'devpilot-release-'));
    const path = join(parent, 'batch');
    let added = false;
    try {
      git(root, 'worktree', 'add', '--detach', path, base);
      added = true;
      const pending = stories.filter(story => story.head && story.target_item_id === null && !ancestor(root, story.head, base));
      const migration = [];
      let head = base;
      while (pending.length) {
        const index = pending.findIndex(story => ancestor(path, story.head, head) ||
          story.dependencies.every(dependency => ancestor(path, dependency, head)));
        if (index === -1) {
          const story = pending[0];
          return { conflict: { story_id: story.id, problem: 'This story depends on commits outside the accepted batch.', files: [] } };
        }
        const [story] = pending.splice(index, 1);
        try {
          git(path, ...commitOptions, 'merge', '--no-edit', '--no-overwrite-ignore', story.head);
          head = git(path, 'rev-parse', 'HEAD');
          migration.push({ id: story.id, acceptance_id: story.acceptance_id, head: story.head });
        } catch (error) {
          const files = git(path, 'diff', '--name-only', '--diff-filter=U', '-z').split('\0').filter(Boolean);
          const conflict = { story_id: story.id, problem: files.length ? 'Combined changes conflict.' : error.message, files };
          // Retain the clean combined parent so the conflicting story can be reviewed against it.
          if (files.length) {
            git(root, 'update-ref', draftRef(token), head);
            conflict.review_ref = draftRef(token);
          }
          return { conflict, migration };
        }
      }
      const included = stories.filter(story => !story.head || acceptedIn(this.db, root, story, head));
      if (!included.length) return { stories: included };
      const version = prepareVersion(path, previousVersion);
      git(path, ...commitOptions, 'commit', '--allow-empty', '-m',
        `Publish ${included.length} DevPilot ${included.length === 1 ? 'story' : 'stories'}`, '-m', 'DevPilot release ' + token);
      head = git(path, 'rev-parse', 'HEAD');
      git(root, 'update-ref', draftRef(token), head);
      return { head, version, stories: included };
    } finally {
      if (added) git(root, 'worktree', 'remove', '--force', path);
      rmdirSync(parent);
    }
  }

  preview(userId, projectId) {
    this.workspace.project(projectId, userId);
    const { draft, previous } = this.workspace.asActor('user', () => this.prepareDraft(userId, projectId), userId);
    this.cleanupDraft(previous, draft.reconciliation_path);
    return draft;
  }

  prepareDraft(userId, projectId) {
    this.recover(projectId);
    const token = randomUUID();
    let root = this.codex.config(userId, projectId).cwd || null;
    let repository = null, base = null, integration = null, head = null, version = null, problem = null, conflict = null;
    try {
      if (!root) fail(409, 'Set the project’s local Git folder before publishing.');
      root = realpathSync(git(root, 'rev-parse', '--show-toplevel'));
      repository = repositoryKey(root);
    } catch (error) { problem = error.message; }
    if (!problem) {
      this.recoverRepository(repository);
      this.codex.recoverAcceptance(root);
      try {
        base = git(root, 'rev-parse', '--verify', mainRef);
        integration = integrationHead(root, projectId);
        problem = this.integrationProblem(projectId, root, integration);
      } catch (error) { problem = error.message; }
    }

    const previous = this.draft(projectId);
    this.discardPartialDraft(previous);
    const previousSnapshot = previous && JSON.parse(previous.snapshot);
    const { source, in_progress } = this.batch(projectId);
    let stories = source.filter(story => story.target_item_id === null || story.root === root)
      .map(({ root: acceptedRoot, needs_acceptance, ...story }) => {
        const readiness = needs_acceptance ? 'Reopen this story and accept a prepared version.'
          : story.head && root !== acceptedRoot ? 'The accepted commit belongs to another repository.'
          : story.head ? 'Accepted commit ready' : 'No managed code changes';
        return { ...story, readiness, ready: !needs_acceptance && (!story.head || root === acceptedRoot) };
      });
    let reconciliationPath = null, migration = null;
    if (!problem && stories.length && stories.every(story => story.ready)) {
      try {
        const priorPath = previous?.root === root && previous.base === base && previousSnapshot.integration === integration
          ? previousSnapshot.draft.reconciliation_path : null;
        const reconciliation = this.reconcile(root, integration, base, priorPath);
        reconciliationPath = reconciliation.path ?? null;
        if (!reconciliation.head) problem = 'Main and project integration conflict. Resolve and commit the merge in the reconciliation worktree, then refresh the batch.';
        else {
          const lastRelease = this.db.prepare(`select version from project_releases where project_id=?
            and version is not null order by number desc limit 1`).get(projectId);
          const result = this.combine(root, reconciliation.head, stories, token, lastRelease?.version);
          version = result.version ?? null;
          head = result.head ?? null;
          conflict = result.conflict ?? null;
          migration = result.migration ?? null;
          stories = result.stories ?? stories;
        }
      } catch (error) { problem = error.message; }
    }
    const draft = { token, branch, stories, in_progress, ready: !!head, version, problem, conflict,
      commit: head, candidate_ref: head ? draftRef(token) : null, reconciliation_path: reconciliationPath,
      notes: stories.map(story => '- ' + story.title.replace(/\s+/g, ' ')).join('\n') };
    this.db.prepare(`insert into release_drafts(project_id,token,root,base,head,snapshot,repository)
      values (?,?,?,?,?,?,?) on conflict(project_id) do update set
      token=excluded.token,root=excluded.root,base=excluded.base,head=excluded.head,snapshot=excluded.snapshot,
      repository=excluded.repository,confirmed_notes=null,confirmed_at=null`)
      .run(projectId, token, root, base, head,
        JSON.stringify({ source: head ? this.eligibleSource(source, root, head) : source, draft, integration, migration }), repository);
    return { draft, previous };
  }

  draft(projectId) {
    return this.db.prepare('select * from release_drafts where project_id=?').get(projectId);
  }

  eligibleSource(source, root, head) {
    return source.filter(story => story.target_item_id === null ||
      (story.root === root && acceptedIn(this.db, root, story, head)));
  }

  cancel(userId, projectId, token) {
    this.workspace.project(projectId, userId);
    const row = this.workspace.asActor('user', () => {
      this.recover(projectId);
      const current = this.draft(projectId);
      if (current?.token !== token) return null;
      this.discardPartialDraft(current);
      this.db.prepare('delete from release_drafts where project_id=?').run(projectId);
      return current;
    }, userId);
    this.cleanupDraft(row);
    return null;
  }

  discardPartialDraft(row) {
    if (row?.confirmed_notes != null)
      restorePartialCheckout(row.root, mainRef, row.base, row.head);
  }

  cleanupDraft(row, keepPath = null) {
    if (!row?.root) return;
    const { draft, integration } = JSON.parse(row.snapshot);
    if (row.head || draft.conflict?.review_ref) {
      try { git(row.root, 'update-ref', '-d', draftRef(row.token)); } catch { /* The checkout can be moved or removed. */ }
    }
    const path = draft.reconciliation_path;
    if (path && path !== keepPath) {
      try {
        const head = git(path, 'rev-parse', 'HEAD');
        const main = refHead(row.root, mainRef);
        if (head !== integration && (!main || !ancestor(row.root, head, main))) return;
        git(row.root, 'worktree', 'remove', path);
        rmdirSync(dirname(path));
      }
      catch { /* Preserve any unresolved merge or local edits in the worktree. */ }
    }
  }

  recoverRepository(repository) {
    for (const { project_id } of this.db.prepare('select project_id from release_drafts where repository=? and confirmed_notes is not null').all(repository))
      this.recover(project_id);
  }

  recover(projectId) {
    if (this.draft(projectId)?.confirmed_notes == null) return;
    const recovered = this.workspace.asActor('user', () => {
      const row = this.draft(projectId);
      if (row?.confirmed_notes == null) return null;
      const { integration } = JSON.parse(row.snapshot);
      if (integration && refHead(row.root, publishedRef(row.token)) !== row.head) return null;
      let applied;
      try { applied = ancestor(row.root, row.head, git(row.root, 'rev-parse', '--verify', mainRef)); }
      catch { fail(409, 'Restore the previous release repository and its main branch to check the pending publication.'); }
      if (applied) {
        this.finishIntegration(projectId, row);
        this.record(projectId, row);
        return row;
      }
      if (integration) fail(409, 'Restore the reviewed publication on main so DevPilot can record its release.');
      return null;
    });
    if (recovered) this.cleanupPublished(recovered);
  }

  cleanupPublished(row) {
    this.cleanupDraft(row);
    for (const story of JSON.parse(row.snapshot).draft.stories) {
      if (!story.head) continue;
      try { git(row.root, 'update-ref', '-d', acceptedRef(story.id), story.head); }
      catch { /* A newer acceptance may have replaced the ref. */ }
    }
  }

  finishIntegration(projectId, row) {
    const { integration } = JSON.parse(row.snapshot);
    if (!integration) return; // A confirmed draft from the previous release workflow.
    const current = refHead(row.root, integrationRef(projectId));
    if (!current) fail(409, 'Restore the integration branch to recover the published release.');
    if (!ancestor(row.root, row.head, current)) {
      if (current !== integration) fail(409, 'Restore the reviewed integration commit to recover the published release.');
      advanceIntegration(row.root, projectId, integration, row.head);
    }
    syncIntegrated(this.db, projectId, row.root, row.head);
  }

  record(projectId, row) {
    const { draft } = JSON.parse(row.snapshot);
    this.workspace.asActor('user', () => {
      this.db.prepare(`insert into project_releases(id,project_id,number,version,branch,commit_hash,root,notes,published_at)
        select ?,?,coalesce(max(number),0)+1,?,?,?,?,?,? from project_releases where project_id=?`)
        .run(row.token, projectId, draft.version ?? null, branch, row.head, row.root, row.confirmed_notes, row.confirmed_at, projectId);
      const insert = this.db.prepare('insert into release_stories(release_id,position,acceptance_id,snapshot) values (?,?,?,?)');
      const markMerged = this.db.prepare("update codex_worktrees set status='merged' where item_id=? and root=? and review_head=? and status='accepted'");
      const shipped = this.db.prepare('delete from integrated_stories where item_id=? and acceptance_id=?');
      draft.stories.forEach(({ ready, readiness, target_item_id, ...story }, position) => {
        insert.run(row.token, position, story.acceptance_id, JSON.stringify(story));
        shipped.run(story.id, story.acceptance_id);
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
    const { source, integration, draft } = JSON.parse(row.snapshot);
    if (!draft.version) fail(409, 'Refresh the batch to assign a release version.');
    const validate = () => {
      const folder = this.codex.config(userId, projectId).cwd;
      if (!folder || realpathSync(git(folder, 'rev-parse', '--show-toplevel')) !== row.root)
        fail(409, 'The project folder changed. Refresh and review the batch.');
      if (refHead(row.root, mainRef) !== row.base)
        fail(409, 'Main changed. Refresh and review the batch before publishing.');
      if (!integration || refHead(row.root, integrationRef(projectId)) !== integration)
        fail(409, 'Project integration changed. Refresh and review the batch before publishing.');
      if (refHead(row.root, draftRef(row.token)) !== row.head ||
        JSON.stringify(source) !== JSON.stringify(this.eligibleSource(this.batch(projectId).source, row.root, row.head)) ||
        this.integrationProblem(projectId, row.root, integration))
        fail(409, 'The release batch changed. Refresh and review it before publishing.');
      if (checkoutOf(row.root, integrationRef(projectId)))
        fail(409, 'Switch the integration worktree to a detached checkout before publishing.');
      if (this.codex.directRunIn(row.root))
        fail(409, 'Stop the direct run in the project folder before publishing.');
      if (!ancestor(row.root, integration, row.head))
        fail(409, 'The candidate does not contain project integration. Refresh the batch.');
    };
    const notes = value.notes;
    if (typeof notes !== 'string' || notes.length > 20000) fail(400, 'Use up to 20,000 characters for release notes.');
    // Persist intent before Git. If the process stops after the fast-forward,
    // the next read records the already-published batch from the same snapshot.
    this.workspace.asActor('user', () => {
      this.recoverRepository(row.repository);
      this.codex.recoverAcceptance(row.root);
      if (this.draft(projectId)?.token !== row.token) fail(409, 'The release changed. Refresh the project planning view.');
      validate();
      const path = checkoutOf(row.root, mainRef);
      if (path && !(this.draft(projectId).confirmed_notes != null && checkoutAlreadyAt(path, row.head)))
        checkCheckout(path, row.base, row.head);
      this.db.prepare('update release_drafts set confirmed_notes=?,confirmed_at=? where token=? and confirmed_notes is not ?')
        .run(notes, new Date().toISOString(), row.token, notes);
    }, userId);
    const release = this.workspace.asActor('user', () => {
      if (this.db.prepare('select id from project_releases where id=? and project_id=?').get(row.token, projectId))
        return this.release(row.token);
      const confirmed = this.draft(projectId);
      if (confirmed?.token !== row.token || confirmed.confirmed_notes !== notes)
        fail(409, 'The release batch changed. Refresh and review it before publishing.');
      this.codex.recoverAcceptance(row.root);
      validate();
      const path = checkoutOf(row.root, mainRef);
      const resume = path && checkoutAlreadyAt(path, row.head) ? path : null;
      updateCheckouts(row.root, row.head, [
        { ref: mainRef, base: row.base },
        { ref: integrationRef(projectId), base: integration },
        { ref: publishedRef(row.token), base: null },
      ], resume);
      this.finishIntegration(projectId, confirmed);
      return this.record(projectId, confirmed);
    });
    this.cleanupPublished(row);
    return release;
  }
}
