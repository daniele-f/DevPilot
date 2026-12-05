import { realpathSync } from 'node:fs';
import { dirtyMergeWorktree, git } from './card-worktrees.mjs';
import { fail } from './workspace.mjs';

export const mainRef = 'refs/heads/main';
export const integrationRef = projectId => 'refs/heads/devpilot/integration/' + projectId;
export const repositoryKey = root => realpathSync(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
export const ancestor = (root, before, after) => before === after ||
  !git(root, 'rev-list', '--max-count=1', before, '--not', after, '--');
export const refHead = (root, ref) => git(root, 'for-each-ref', '--format=%(objectname) %(refname)', ref)
  .split('\n').find(line => line.endsWith(' ' + ref))?.split(' ')[0] ?? null;

export function legacyReviewParent(root, projectId, base) {
  const legacy = refHead(root, integrationRef(projectId));
  return legacy && !ancestor(root, legacy, base) ? legacy : null;
}

const localReceiver = mode => 'git -c core.hooksPath=/dev/null -c core.longpaths=true ' +
  `-c receive.denyCurrentBranch=${mode} -c receive.denyNonFastForwards=true -c receive.advertiseAtomic=true receive-pack`;

export function integrationHead(root, projectId, fallbackBranch = 'main') {
  const ref = integrationRef(projectId);
  const existing = refHead(root, ref);
  if (existing) return existing;
  const base = refHead(root, mainRef) || git(root, 'rev-parse', '--verify', 'refs/heads/' + fallbackBranch);
  try { git(root, 'update-ref', ref, base, '0'.repeat(base.length)); }
  catch (error) {
    const seeded = refHead(root, ref);
    if (seeded) return seeded;
    throw error;
  }
  return base;
}

export function checkoutOf(root, ref) {
  const worktree = git(root, 'worktree', 'list', '--porcelain', '-z').split('\0\0')
    .map(entry => entry.split('\0')).find(entry => entry.includes('branch ' + ref));
  return worktree ? worktree[0].slice('worktree '.length) : null;
}

export function checkCheckout(checkout, base, head) {
  if (git(checkout, 'status', '--porcelain', '--untracked-files=normal'))
    dirtyMergeWorktree(checkout, 'The target worktree has uncommitted changes. Commit or stash them before continuing.');
  checkIgnoredCollisions(checkout, base, head);
}

function checkIgnoredCollisions(checkout, base, head) {
  const added = git(checkout, 'diff', '--name-only', '--no-renames', '--diff-filter=A', '-z', base, head).split('\0').filter(Boolean);
  if (added.length) {
    const ignoreCase = git(checkout, 'config', '--type=bool', '--default=false', 'core.ignoreCase') === 'true';
    const normalize = name => (ignoreCase ? name.toLowerCase() : name).replace(/\/$/, '');
    const ignored = git(checkout, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z')
      .split('\0').filter(Boolean).map(normalize);
    const collision = added.find(name => {
      const file = normalize(name);
      return ignored.some(path => file === path || file.startsWith(path + '/') || path.startsWith(file + '/'));
    });
    if (collision) fail(409, `Updating the target would overwrite ignored work at ${collision}. Move it aside, then retry.`);
  }
}

export function checkoutAlreadyAt(path, head) {
  // Git's receiver can update the index and files before the ref transaction.
  // Resume only from the exact candidate tree, with no additional local work.
  return !!git(path, 'status', '--porcelain') &&
    !git(path, 'diff', '--cached', '--name-only', '-z', head, '--') &&
    !git(path, 'diff', '--name-only', '-z', '--') &&
    !git(path, 'ls-files', '--others', '--exclude-standard', '-z');
}

export function restorePartialCheckout(root, ref, base, head) {
  const path = checkoutOf(root, ref);
  if (!path || refHead(root, ref) !== base || !checkoutAlreadyAt(path, head)) return;
  checkIgnoredCollisions(path, head, base);
  git(path, 'read-tree', '-u', '-m', head, base);
}

export function updateCheckouts(root, head, targets, resumeCheckout = null) {
  for (const { ref, base } of targets) {
    if (refHead(root, ref) !== base || (base && !ancestor(root, base, head)))
      fail(409, 'The target changed. Prepare and test a fresh version.');
    const checkout = base && checkoutOf(root, ref);
    if (checkout && resumeCheckout) {
      if (checkout !== resumeCheckout || !checkoutAlreadyAt(checkout, head))
        fail(409, 'The target checkout changed. Restore the reviewed files or move local edits aside before retrying.');
    } else if (checkout) checkCheckout(checkout, base, head);
  }
  // Lease every ref in the operation. The local receiver also checks and
  // updates the checked-out target, including a linked worktree.
  git(root, '-c', 'protocol.allow=never', '-c', 'protocol.file.allow=always',
    'send-pack', '--atomic', '--no-signed', `--receive-pack=${localReceiver(resumeCheckout ? 'ignore' : 'updateInstead')}`,
    ...targets.map(({ ref, base }) => `--force-with-lease=${ref}:${base ?? ''}`), '--', root,
    ...targets.map(({ ref }) => `${head}:${ref}`));
}

export function advanceIntegration(root, projectId, base, head) {
  const ref = integrationRef(projectId);
  if (checkoutOf(root, ref)) fail(409, 'Switch the integration worktree to a detached checkout so DevPilot can update the branch.');
  if (!ancestor(root, base, head)) fail(409, 'The reviewed commit does not contain project integration. Prepare it again.');
  git(root, 'update-ref', ref, head, base);
}

export function acceptedIn(db, root, story, head) {
  if (story.target_item_id === null) return ancestor(root, story.head, head);
  const source = db.prepare(`select id,accepted_head as head,accepted_root as root,accepted_target_item_id as target_item_id
    from items i where id=? and (status='done' or exists(select 1 from release_stories r where r.acceptance_id=i.acceptance_id))`);
  const visited = new Set();
  while (story.target_item_id !== null) {
    if (visited.has(story.id)) return false;
    visited.add(story.id);
    const destination = source.get(story.target_item_id);
    if (!destination?.head || destination.root !== root || !ancestor(root, story.head, destination.head)) return false;
    story = destination;
  }
  return ancestor(root, story.head, head);
}

export function syncIntegrated(db, projectId, root, head) {
  const pending = db.prepare(`select i.id,i.acceptance_id,i.accepted_head as head,i.accepted_target_item_id as target_item_id from items i
    left join release_stories r on r.acceptance_id=i.acceptance_id
    left join integrated_stories s on s.item_id=i.id
    where i.project_id=? and i.status='done' and i.accepted_root=? and i.accepted_head is not null
      and r.acceptance_id is null and s.acceptance_id is not i.acceptance_id`).all(projectId, root);
  const save = db.prepare(`insert into integrated_stories(item_id,acceptance_id,root,head) values(?,?,?,?)
    on conflict(item_id) do update set acceptance_id=excluded.acceptance_id, root=excluded.root, head=excluded.head`);
  const clearSnapshot = db.prepare(`update codex_worktrees set fork_snapshot_tree=null,fork_snapshot_unknown=0
    where item_id=? and (fork_snapshot_tree is not null or fork_snapshot_unknown=1)`);
  for (const story of pending) {
    if (acceptedIn(db, root, story, head)) {
      save.run(story.id, story.acceptance_id, root, story.head);
      clearSnapshot.run(story.id);
    }
  }
}
