import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { acceptedRef, git } from './card-worktrees.mjs';
import { acceptedIn, advanceIntegration, ancestor, checkCheckout, checkoutAlreadyAt, checkoutOf, integrationHead, integrationRef,
  mainRef, refHead, repositoryKey, restorePartialCheckout, syncIntegrated, updateCheckouts } from './project-integration.mjs';
import { resolveReleaseConflict } from './release-conflict-run.mjs';
import { candidateWorkflow } from './release-ci.mjs';
import { pushRelease, pushReleaseCandidate, readReleaseRemote, removeReleaseCandidate, remoteReleaseApplied,
  verifyReleaseAncestry, verifyReleaseRemote } from './release-remote.mjs';
import { matchesReviewedWorktree } from './story-acceptance.mjs';
import { fail, text } from './workspace.mjs';

const branch = 'main';
const commitOptions = ['-c', 'user.name=DevPilot', '-c', 'user.email=devpilot@local.invalid', '-c', 'commit.gpgsign=false'];
const mergeOptions = [...commitOptions, '-c', 'rerere.enabled=false', 'merge', '--no-edit', '--no-overwrite-ignore'];
const draftRef = token => 'refs/devpilot/releases/' + token;
const publishedRef = token => 'refs/devpilot/published/' + token;
const pushedRef = token => 'refs/devpilot/pushed/' + token;
const conflictedFiles = path => git(path, 'diff', '--name-only', '--diff-filter=U', '-z').split('\0').filter(Boolean);

function versionParts(version, status = 409, message = 'Use a major.minor.patch version in the DevPilot package manifest before preparing the release.') {
  if (typeof version !== 'string' || version !== version.trim() || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    fail(status, message);
  const parts = version.split('.').map(Number);
  if (!parts.every(Number.isSafeInteger)) fail(status, 'A release version component is too large.');
  return parts;
}

function compareVersionParts(left, right) {
  const difference = left.findIndex((part, index) => part !== right[index]);
  return difference === -1 ? 0 : left[difference] - right[difference];
}

function prepareVersion(path, previousVersion, requestedVersion) {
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
    if (!parts || compareVersionParts(packageParts, parts) > 0) parts = packageParts;
  }
  let version = requestedVersion ?? '0.1.0';
  if (parts) {
    if (requestedVersion !== undefined) {
      if (compareVersionParts(versionParts(requestedVersion), parts) <= 0)
        fail(409, `Enter a release version higher than ${parts.join('.')}.`);
    } else {
      if (!Number.isSafeInteger(++parts[2])) fail(409, 'The patch version cannot be incremented.');
      version = parts.join('.');
    }
  }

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
  recoveries = new Map();
  closing = false;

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
    const ci = this.db.prepare(`select status,result,repair_item_id,
      exists(select 1 from codex_runs where item_id=release_ci.repair_item_id) as repair_started
      from release_ci where release_id=?`).get(id);
    const { url, detail, jobs } = ci ? JSON.parse(ci.result) : {};
    return { ...release, ci: ci ? { status: ci.status, url, detail, jobs, repair_item_id: ci.repair_item_id,
      repair_started: Boolean(ci.repair_started) } : null,
      stories: this.db.prepare('select snapshot from release_stories where release_id=? order by position')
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
    const draft = row ? this.presentDraft(row) : null;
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

  integrationProblem(projectId, root, integration, main) {
    const tracked = this.db.prepare(`select i.id,i.title,i.status,i.acceptance_id,s.root,s.head,s.acceptance_id as integrated_id
      from integrated_stories s join items i on i.id=s.item_id where i.project_id=? order by i.card_number`).all(projectId);
    for (const story of tracked) {
      if (story.root !== root || (!ancestor(root, story.head, main) && !ancestor(root, story.head, integration)))
        return { story_id: story.id, message: `Restore the accepted history for “${story.title}” before preparing a release.` };
      if (story.status !== 'done' || story.acceptance_id !== story.integrated_id)
        return { story_id: story.id, message: story.status !== 'done'
          ? `“${story.title}” was reopened after its commit was integrated. Return the unchanged story to Done, or review and accept a correction or revert in “${story.title}”.`
          : `The acceptance for “${story.title}” does not match the integrated commit. Reopen the story, then test and accept the current version or a revert.` };
    }
    return null;
  }

  restoreUnchangedAcceptances(projectId, root, integration, main) {
    // Older versions replaced an acceptance on status-only reclosure. Restore
    // it only when the recorded approval, Git worktree and integration agree.
    const candidates = this.db.prepare(`select s.acceptance_id as integrated_id,s.head,s.root,w.*
      from integrated_stories s join items i on i.id=s.item_id join codex_worktrees w on w.item_id=i.id
      where i.project_id=? and i.status='done' and i.accepted_head is null
        and i.acceptance_id is not s.acceptance_id
        and s.root=? and w.root=s.root and w.review_head=s.head and w.review_base is not null
        and w.status in ('accepted','merged')
        and (w.target_path is null or w.target_item_id is not null)
        and not exists(select 1 from release_stories r where r.acceptance_id in (s.acceptance_id,i.acceptance_id))`)
      .all(projectId, root);
    for (const card of candidates) {
      if (refHead(root, acceptedRef(card.item_id)) !== card.head ||
        (!ancestor(root, card.head, main) && !ancestor(root, card.head, integration)) ||
        !matchesReviewedWorktree(card, { accepted_head: card.head, accepted_root: root, accepted_target_item_id: card.target_item_id })) continue;
      this.db.prepare(`update items set acceptance_id=?,accepted_at=null,accepted_head=?,accepted_root=?,
        accepted_base=null,accepted_review_base=?,accepted_target_item_id=? where id=?`)
        .run(card.integrated_id, card.head, root, card.review_base, card.target_item_id, card.item_id);
    }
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
    const legacy = refHead(card.root, integrationRef(item.project_id));
    if (!review.parent || !main || !ancestor(card.root, review.main, main) ||
      (!ancestor(card.root, review.base, base) && !(legacy && ancestor(card.root, review.base, legacy))))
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

  combine(projectId, root, path, stories, token, requestedVersion, migration = []) {
    let head = git(path, 'rev-parse', 'HEAD');
    const pending = stories.filter(story => story.head && story.target_item_id === null && !ancestor(path, story.head, head));
    while (pending.length) {
      const index = pending.findIndex(story => ancestor(path, story.head, head) ||
        story.dependencies.every(dependency => ancestor(path, dependency, head)));
      if (index === -1) {
        const story = pending[0];
        return { conflict: { story_id: story.id, problem: 'This story depends on commits outside the accepted batch.', files: [] } };
      }
      const [story] = pending.splice(index, 1);
      try {
        git(path, ...mergeOptions, story.head);
        head = git(path, 'rev-parse', 'HEAD');
        migration.push({ id: story.id, acceptance_id: story.acceptance_id, head: story.head });
      } catch (error) {
        const files = conflictedFiles(path);
        const conflict = { story_id: story.id, problem: files.length ? 'Combined changes conflict.' : error.message, files };
        if (files.length) conflict.review_ref = draftRef(token);
        return { conflict, checkpoint: files.length ? head : null, migration };
      }
    }
    const included = stories.filter(story => !story.head || acceptedIn(this.db, root, story, head));
    if (!included.length) return { stories: included };
    const lastRelease = this.db.prepare(`select version from project_releases where project_id=?
      and version is not null order by number desc limit 1`).get(projectId);
    const version = prepareVersion(path, lastRelease?.version, requestedVersion);
    git(path, ...commitOptions, 'commit', '--allow-empty', '-m',
      `Publish ${included.length} DevPilot ${included.length === 1 ? 'story' : 'stories'}`, '-m', 'DevPilot release ' + token);
    return { head: git(path, 'rev-parse', 'HEAD'), version, stories: included };
  }

  preview(userId, projectId, requestedVersion) {
    this.workspace.project(projectId, userId);
    this.requireIdle(projectId);
    if (requestedVersion !== undefined)
      versionParts(requestedVersion, 400, 'Enter a release version in major.minor.patch format.');
    const { draft, previous } = this.workspace.asActor('user', () => this.prepareDraft(userId, projectId, requestedVersion), userId);
    this.cleanupDraft(previous, draft.reconciliation_path);
    return this.presentDraft(this.draft(projectId));
  }

  prepareDraft(userId, projectId, requestedVersion) {
    this.recover(projectId);
    const token = randomUUID();
    let root = this.codex.config(userId, projectId).cwd || null;
    let repository = null, base = null, integration = null, head = null, version = null, problem = null, conflict = null, blocker = null;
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
        this.restoreUnchangedAcceptances(projectId, root, integration, base);
        blocker = this.integrationProblem(projectId, root, integration, base);
        problem = blocker?.message ?? null;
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
    let reconciliationPath = null, migration = null, remote = null;
    if (!problem && stories.length && stories.every(story => story.ready)) {
      try {
        remote = readReleaseRemote(root);
        const priorPath = previous?.root === root && previous.base === base && previousSnapshot.integration === integration
          ? previousSnapshot.draft.reconciliation_path : null;
        const reconciliation = this.reconcile(root, integration, base, priorPath);
        reconciliationPath = reconciliation.path ?? null;
        if (!reconciliation.head) problem = 'Main and project integration conflict. Resolve and commit the merge in the reconciliation worktree, then refresh the batch.';
        else {
          const candidate = this.candidate(root, reconciliation.head);
          let result;
          try { result = this.combine(projectId, root, candidate.path, stories, token, requestedVersion); }
          finally { candidate.close(); }
          if (result.head) verifyReleaseAncestry(root, remote, result.head);
          if (result.head || result.checkpoint) git(root, 'update-ref', draftRef(token), result.head || result.checkpoint);
          head = result.head ?? null;
          version = result.version ?? null;
          conflict = result.conflict ?? null;
          migration = result.migration ?? null;
          stories = result.stories ?? stories;
        }
      } catch (error) { problem = error.message; }
    }
    const draft = { token, branch, stories, in_progress, ready: !!head, version, requested_version: requestedVersion, problem, blocker, conflict,
      commit: head, candidate_ref: head ? draftRef(token) : null, reconciliation_path: reconciliationPath,
      notes: stories.map(story => '- ' + story.title.replace(/\s+/g, ' ')).join('\n') };
    this.db.prepare(`insert into release_drafts(project_id,token,root,base,head,snapshot,repository)
      values (?,?,?,?,?,?,?) on conflict(project_id) do update set
      token=excluded.token,root=excluded.root,base=excluded.base,head=excluded.head,snapshot=excluded.snapshot,
      repository=excluded.repository,confirmed_notes=null,confirmed_at=null`)
      .run(projectId, token, root, base, head,
        JSON.stringify({ source: head ? this.eligibleSource(source, root, head) : source, draft, integration, migration, remote }), repository);
    return { draft, previous };
  }

  draft(projectId) {
    return this.db.prepare(`select d.*,c.branch as ci_branch,c.status as ci_status,c.result as ci_result,c.repository as ci_repository
      from release_drafts d left join release_candidate_ci c
      on c.project_id=d.project_id and c.token=d.token and c.commit_hash=d.head where d.project_id=?`).get(projectId);
  }

  presentDraft(row) {
    const { draft, remote } = JSON.parse(row.snapshot);
    const ci = row.ci_status ? JSON.parse(row.ci_result) : {};
    return { version: null, ...draft, ci_required: !!remote?.github,
      ci: row.ci_status ? { status: row.ci_status, url: ci.url, detail: ci.detail, jobs: ci.jobs,
        story_failures: ci.story_failures } : null };
  }

  requireCandidateCi(row, remote) {
    if (remote?.github && (row.ci_status !== 'passed' || row.ci_repository !== remote.github))
      fail(409, 'Run CI and wait for it to pass on this exact release candidate before publishing.');
  }

  runCandidateCi(userId, projectId, token) {
    this.workspace.project(projectId, userId);
    this.requireIdle(projectId);
    this.recover(projectId);
    const row = this.draft(projectId);
    if (!row?.head || row.token !== token || row.confirmed_notes != null ||
        refHead(row.root, draftRef(token)) !== row.head)
      fail(409, 'Refresh and review the current candidate before running CI.');
    const { remote } = JSON.parse(row.snapshot);
    if (!remote?.github) fail(409, 'This candidate does not publish to GitHub.');
    if (['waiting', 'running', 'passed'].includes(row.ci_status)) return this.presentDraft(row);
    try { git(row.root, 'cat-file', '-e', `${row.head}:${candidateWorkflow}`); }
    catch { fail(409, `The candidate needs a ${candidateWorkflow} workflow that runs on devpilot-ci branches.`); }
    const branch = 'devpilot-ci/' + randomUUID();
    this.db.prepare(`insert into release_candidate_ci(project_id,token,commit_hash,repository,branch,started_at)
      values (?,?,?,?,?,?) on conflict(project_id) do update set token=excluded.token,commit_hash=excluded.commit_hash,
      repository=excluded.repository,branch=excluded.branch,started_at=excluded.started_at,status='waiting',result='{}'`)
      .run(projectId, token, row.head, remote.github, branch, Date.now());
    // Keep the attempt identity durable even if Git finishes after an interruption.
    try { this.sendCandidateToCi(row, remote, branch); }
    catch (error) {
      this.db.prepare("update release_candidate_ci set status='unavailable',result=? where project_id=? and branch=?")
        .run(JSON.stringify({ detail: error.message }), projectId, branch);
      this.cleanupCandidateBranch(row, remote);
      throw error;
    }
    this.releaseCi?.schedule();
    this.cleanupCandidateBranch(row, remote);
    return this.presentDraft(this.draft(projectId));
  }

  sendCandidateToCi(row, remote, branch) {
    verifyReleaseRemote(row.root, remote, row.head);
    pushReleaseCandidate(row.root, remote, row.head, branch);
  }

  eligibleSource(source, root, head) {
    return source.filter(story => story.target_item_id === null ||
      (story.root === root && acceptedIn(this.db, root, story, head)));
  }

  cancel(userId, projectId, token) {
    this.workspace.project(projectId, userId);
    this.requireIdle(projectId);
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

  requireIdle(projectId) {
    if (this.recoveries.has(projectId)) fail(409, 'Wait for Codex recovery to finish or cancel it first.');
  }

  async resolveConflict(userId, projectId, token, signal) {
    this.workspace.project(projectId, userId);
    if (this.closing) fail(503, 'Release recovery is shutting down.');
    this.requireIdle(projectId);
    const row = this.draft(projectId);
    if (row?.token !== token || row.head) fail(409, 'Review the current release conflict before starting Codex.');
    const { source, draft, integration, migration, remote } = JSON.parse(row.snapshot);
    const conflict = draft.conflict;
    if (!conflict?.review_ref || !conflict.files.length) fail(409, 'There is no combined merge conflict to resolve.');
    const story = draft.stories.find(story => story.id === conflict.story_id);
    const checkpoint = refHead(row.root, draftRef(token));
    if (!story?.head || !integration || !migration || !checkpoint)
      fail(409, 'Refresh the batch to prepare the current release conflict.');
    const validate = () => {
      const { cwd } = this.codex.config(userId, projectId);
      if (!cwd || realpathSync(git(cwd, 'rev-parse', '--show-toplevel')) !== row.root ||
        refHead(row.root, mainRef) !== row.base || refHead(row.root, integrationRef(projectId)) !== integration ||
        this.draft(projectId)?.token !== token || refHead(row.root, draftRef(token)) !== checkpoint ||
        this.integrationProblem(projectId, row.root, integration, row.base) ||
        JSON.stringify(this.batch(projectId).source) !== JSON.stringify(source))
        fail(409, 'Main, project integration, the project folder, or the release batch changed. Refresh the batch before retrying.');
      verifyReleaseRemote(row.root, remote);
    };
    validate();
    const controller = new AbortController();
    const active = { token, controller, done: null };
    const combinedSignal = AbortSignal.any([signal, controller.signal]);
    this.recoveries.set(projectId, active);
    active.done = (async () => {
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
        next = this.combine(projectId, row.root, path, draft.stories, token, draft.requested_version, [
          ...migration, { id: story.id, acceptance_id: story.acceptance_id, head: story.head },
        ]);
      } finally { candidate.close(); }
      const head = next.head ?? null;
      if (head) verifyReleaseAncestry(row.root, remote, head);
      const stories = next.stories ?? draft.stories;
      const updated = { ...draft, stories, ready: !!head, version: next.version ?? null, conflict: next.conflict ?? null,
        commit: head, candidate_ref: head ? draftRef(token) : null,
        notes: stories.map(story => '- ' + story.title.replace(/\s+/g, ' ')).join('\n') };
      const snapshot = { source: head ? this.eligibleSource(source, row.root, head) : source,
        draft: updated, integration, migration: next.migration ?? null, remote };
      const nextRef = head ?? next.checkpoint;
      if (nextRef) git(row.root, 'update-ref', draftRef(token), nextRef, checkpoint);
      this.db.prepare('update release_drafts set head=?,snapshot=? where project_id=? and token=?')
        .run(head, JSON.stringify(snapshot), projectId, token);
      if (!nextRef) git(row.root, 'update-ref', '-d', draftRef(token), checkpoint);
      return this.presentDraft(this.draft(projectId));
    })();
    try { return await active.done; }
    catch (error) {
      if (combinedSignal.aborted) return this.presentDraft(row);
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

  discardPartialDraft(row) {
    if (row?.confirmed_notes != null)
      restorePartialCheckout(row.root, mainRef, row.base, row.head);
  }

  cleanupDraft(row, keepPath = null) {
    if (!row?.root) return;
    const { draft, integration, remote } = JSON.parse(row.snapshot);
    this.cleanupCandidateBranch(row, remote);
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

  cleanupCandidateBranch(row, remote) {
    if (!row.ci_branch || !remote?.github) return;
    try { removeReleaseCandidate(row.root, remote, row.head, row.ci_branch); }
    catch { /* The branch is disposable. Never overwrite a branch that changed. */ }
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
      const { integration, remote } = JSON.parse(row.snapshot);
      if (integration && refHead(row.root, publishedRef(row.token)) !== row.head) return null;
      let applied;
      try { applied = ancestor(row.root, row.head, git(row.root, 'rev-parse', '--verify', mainRef)); }
      catch { fail(409, 'Restore the previous release repository and its main branch to check the pending publication.'); }
      if (applied) {
        if (remote && refHead(row.root, pushedRef(row.token)) !== row.head &&
          !remoteReleaseApplied(row.root, remote, row.head)) return null;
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
    const { draft, remote } = JSON.parse(row.snapshot);
    if (remote) {
      try { git(row.root, 'update-ref', '-d', pushedRef(row.token), row.head); }
      catch { /* The recorded release is authoritative. */ }
    }
    for (const story of draft.stories) {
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
    const { draft, remote } = JSON.parse(row.snapshot);
    this.workspace.asActor('user', () => {
      this.db.prepare(`insert into project_releases(id,project_id,number,version,branch,commit_hash,root,notes,published_at)
        select ?,?,coalesce(max(number),0)+1,?,?,?,?,?,? from project_releases where project_id=?`)
        .run(row.token, projectId, draft.version ?? null, branch, row.head, row.root, row.confirmed_notes, row.confirmed_at, projectId);
      if (remote?.github)
        this.db.prepare('insert into release_ci(release_id,repository,started_at) values(?,?,?)')
          .run(row.token, remote.github, Date.now());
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
    this.releaseCi?.schedule();
    return this.release(row.token);
  }

  publish(userId, projectId, value) {
    this.workspace.project(projectId, userId);
    this.requireIdle(projectId);
    this.recover(projectId);
    if (typeof value.token !== 'string') fail(400, 'Review a release preview before publishing.');
    if (this.db.prepare('select id from project_releases where id=? and project_id=?').get(value.token, projectId))
      return this.release(value.token);
    const row = this.draft(projectId);
    if (!row?.head || value.token !== row.token) fail(409, 'Refresh and review the release batch before publishing.');
    const { source, integration, draft, remote } = JSON.parse(row.snapshot);
    if (remote === undefined) fail(409, 'Refresh the batch to review the current release destination.');
    if (!draft.version) fail(409, 'Refresh the batch to assign a release version.');
    this.requireCandidateCi(row, remote);
    const validate = () => {
      const folder = this.codex.config(userId, projectId).cwd;
      if (!folder || realpathSync(git(folder, 'rev-parse', '--show-toplevel')) !== row.root)
        fail(409, 'The project folder changed. Refresh and review the batch.');
      const localApplied = refHead(row.root, publishedRef(row.token)) === row.head;
      const main = localApplied ? row.head : row.base;
      const accepted = localApplied ? row.head : integration;
      if (refHead(row.root, mainRef) !== main)
        fail(409, 'Main changed. Refresh and review the batch before publishing.');
      if (!integration || refHead(row.root, integrationRef(projectId)) !== accepted)
        fail(409, 'Project integration changed. Refresh and review the batch before publishing.');
      if (refHead(row.root, draftRef(row.token)) !== row.head ||
        JSON.stringify(source) !== JSON.stringify(this.eligibleSource(this.batch(projectId).source, row.root, row.head)) ||
        this.integrationProblem(projectId, row.root, accepted, main))
        fail(409, 'The release batch changed. Refresh and review it before publishing.');
      if (checkoutOf(row.root, integrationRef(projectId)))
        fail(409, 'Switch the integration worktree to a detached checkout before publishing.');
      if (!ancestor(row.root, integration, row.head))
        fail(409, 'The candidate does not contain project integration. Refresh the batch.');
      verifyReleaseRemote(row.root, remote, row.head);
      return localApplied;
    };
    const notes = value.notes;
    if (typeof notes !== 'string' || notes.length > 20000) fail(400, 'Use up to 20,000 characters for release notes.');
    // Persist intent before Git. If the process stops after the fast-forward,
    // the next read records the already-published batch from the same snapshot.
    this.workspace.asActor('user', () => {
      this.recoverRepository(row.repository);
      this.codex.recoverAcceptance(row.root);
      if (this.draft(projectId)?.token !== row.token) fail(409, 'The release changed. Refresh the project planning view.');
      const localApplied = validate();
      const path = localApplied ? null : checkoutOf(row.root, mainRef);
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
      this.requireCandidateCi(confirmed, remote);
      this.codex.recoverAcceptance(row.root);
      const localApplied = validate();
      if (!localApplied) {
        const path = checkoutOf(row.root, mainRef);
        const resume = path && checkoutAlreadyAt(path, row.head) ? path : null;
        updateCheckouts(row.root, row.head, [
          { ref: mainRef, base: row.base },
          { ref: integrationRef(projectId), base: integration },
          { ref: publishedRef(row.token), base: null },
        ], resume);
      }
      if (remote) {
        pushRelease(row.root, remote, row.head);
        git(row.root, 'update-ref', pushedRef(row.token), row.head);
      }
      this.finishIntegration(projectId, confirmed);
      return this.record(projectId, confirmed);
    });
    this.cleanupPublished(row);
    return release;
  }
}
