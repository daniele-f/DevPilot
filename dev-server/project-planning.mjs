import { randomUUID } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, rmdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acceptedRef, git } from './card-worktrees.mjs';
import { fail, text } from './workspace.mjs';

const branch = 'main';
const mainRef = 'refs/heads/main';
const commitOptions = ['-c', 'user.name=DevPilot', '-c', 'user.email=devpilot@local.invalid', '-c', 'commit.gpgsign=false'];
const draftRef = token => 'refs/devpilot/releases/' + token;
const localReceiver = 'git -c core.hooksPath=/dev/null -c core.longpaths=true ' +
  '-c receive.denyCurrentBranch=updateInstead -c receive.denyNonFastForwards=true receive-pack';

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

  combine(root, base, stories, token, previousVersion) {
    const parent = mkdtempSync(join(tmpdir(), 'devpilot-release-'));
    const path = join(parent, 'batch');
    let added = false;
    try {
      git(root, 'worktree', 'add', '--detach', path, base);
      added = true;
      const pending = stories.filter(story => story.head);
      let head = base;
      while (pending.length) {
        const index = pending.findIndex(story => story.dependencies.every(dependency => ancestor(path, dependency, head)));
        if (index === -1) {
          const story = pending[0];
          return { story_id: story.id, problem: 'This story depends on commits outside main and the accepted batch.', files: [] };
        }
        const [story] = pending.splice(index, 1);
        try {
          git(path, ...commitOptions, 'merge', '--no-edit', '--no-overwrite-ignore', story.head);
          head = git(path, 'rev-parse', 'HEAD');
        } catch (error) {
          const files = git(path, 'diff', '--name-only', '--diff-filter=U', '-z').split('\0').filter(Boolean);
          const conflict = { story_id: story.id, problem: files.length ? 'Combined changes conflict.' : error.message, files };
          // Retain the clean combined parent so the conflicting story can be reviewed against it.
          if (files.length) {
            git(root, 'update-ref', draftRef(token), head);
            conflict.review_ref = draftRef(token);
          }
          return conflict;
        }
      }
      const version = prepareVersion(path, previousVersion);
      git(path, ...commitOptions, 'commit', '--allow-empty', '-m',
        `Publish ${stories.length} DevPilot ${stories.length === 1 ? 'story' : 'stories'}`, '-m', 'DevPilot release ' + token);
      head = git(path, 'rev-parse', 'HEAD');
      git(root, 'update-ref', draftRef(token), head);
      return { head, version };
    } finally {
      if (added) git(root, 'worktree', 'remove', '--force', path);
      rmdirSync(parent);
    }
  }

  preview(userId, projectId) {
    this.workspace.project(projectId, userId);
    this.recover(projectId);
    const token = randomUUID();
    const { source, in_progress } = this.batch(projectId);
    let root = this.codex.config(userId, projectId).cwd || null;
    let base = null, head = null, version = null, problem = null, conflict = null;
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
        const previous = this.db.prepare(`select version from project_releases where project_id=?
          and version is not null order by number desc limit 1`).get(projectId);
        const result = this.combine(root, base, stories, token, previous?.version);
        if (result.head) ({ head, version } = result);
        else conflict = result;
      } catch (error) { problem = error.message; }
    }
    const draft = { token, branch, stories, in_progress, ready: !!head, version, problem, conflict,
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
      this.db.prepare(`insert into project_releases(id,project_id,number,version,branch,commit_hash,root,notes,published_at)
        select ?,?,coalesce(max(number),0)+1,?,?,?,?,?,? from project_releases where project_id=?`)
        .run(row.token, projectId, draft.version ?? null, branch, row.head, row.root, row.confirmed_notes, row.confirmed_at, projectId);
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
    const { source, draft } = JSON.parse(row.snapshot);
    if (!draft.version) fail(409, 'Refresh the batch to assign a release version.');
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
