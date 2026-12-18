import { seedBoard } from './fixtures/connected-board.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { git } from './card-worktrees.mjs';
import { CodexRuns } from './codex-runs.mjs';
import { ProjectPlanning } from './project-planning.mjs';
import { Workspace } from './workspace.mjs';

function setup(t, legacy = false) {
  const db = new DatabaseSync(':memory:');
  db.exec('pragma foreign_keys=on');
  const directory = new URL('./migrations/', import.meta.url);
  const migration = '042_preserve_code_acceptance.sql';
  const migrate = file => db.exec(readFileSync(new URL(file, directory), 'utf8'));
  const files = readdirSync(directory).filter(file => file.endsWith('.sql')).sort();
  // Only the acceptance trigger needs its legacy behavior. The workspace
  // methods used to prepare the story require the current onboarding schema.
  for (const file of files) if (!legacy || file !== migration) migrate(file);
  const parent = mkdtempSync(join(tmpdir(), 'dp-acceptance-'));
  const folder = join(parent, 'repo');
  t.after(() => { db.close(); rmSync(parent, { recursive: true, force: true }); });
  git(parent, 'init', '-b', 'main', folder);
  const root = realpathSync(git(folder, 'rev-parse', '--show-toplevel'));
  git(root, 'config', 'user.name', 'DevPilot Test');
  git(root, 'config', 'user.email', 'test@local.invalid');
  git(root, 'commit', '--allow-empty', '-m', 'Base');
  const user = 'owner';
  db.prepare('insert into users values (?,?,?,?)').run(user, user, 'salt', 'hash');
  const workspace = new Workspace(db);
  const project = seedBoard(workspace, user, 'Planning');
  const runs = new CodexRuns(db, workspace, ['unused']);
  const planning = new ProjectPlanning(db, workspace, runs);
  const title = 'Reviewed feature';
  const story = workspace.saveItem(user, project.id, { title, description: '', type: 'feature', status: 'testing' });
  const tree = { path: join(parent, 'card'), branch: 'review-card' };
  git(root, 'worktree', 'add', '-b', tree.branch, tree.path, 'main');
  db.prepare(`insert into codex_worktrees(item_id,project_id,root,path,branch,target_branch,creation_head)
    values(?,?,?,?,?,'main',?)`).run(story.id, project.id, root, tree.path, tree.branch, git(root, 'rev-parse', 'main'));
  runs.config = () => ({ cwd: root });
  const move = status => workspace.saveItem(user, project.id, { status }, story.id);
  const current = () => workspace.item(story.id, user);
  const change = value => writeFileSync(join(tree.path, 'feature.txt'), value);
  const approve = () => {
    const card = runs.worktrees.prepare(runs.worktree(user, story.id), story, git(root, 'rev-parse', 'main'));
    git(root, 'merge', '--ff-only', card.review_head);
    workspace.asActor('user', () => runs.recordAcceptance({
      card, itemId: story.id, userId: user, creation: card.creation_head, ref: 'refs/heads/main',
    }), user);
    return card;
  };
  const preview = () => planning.preview(user, project.id);
  // Use local fast-forwards to exercise the record lifecycle without HTTP or
  // the platform-specific send-pack receiver used by the integration suite.
  const recordRelease = draft => {
    git(root, 'merge', '--ff-only', draft.commit);
    planning.record(project.id, { ...planning.draft(project.id), confirmed_notes: 'Reviewed feature',
      confirmed_at: new Date().toISOString() });
  };
  const legacyMove = status => db.prepare('update items set status=? where id=?').run(status, story.id);
  const migrateToCurrent = () => migrate(migration);
  return { story, tree, move, current, change, approve, preview, recordRelease, legacyMove, migrate: migrateToCurrent };
}

test('status-only reclosure preserves Git acceptance and does not rerelease a published commit', t => {
  const { story, move, current, change, approve, preview, recordRelease } = setup(t);
  change('accepted');
  const reviewed = approve();
  const accepted = current();
  const reopened = move('testing');
  assert.equal(reopened.acceptance_id, accepted.acceptance_id);
  assert.equal(reopened.accepted_head, reviewed.review_head);
  const blocked = preview();
  assert.equal(blocked.ready, false);
  assert.equal(blocked.blocker.story_id, story.id);
  assert.match(blocked.problem, /reopened.*correction or revert/);
  const reclosed = move('done');
  assert.equal(reclosed.acceptance_id, accepted.acceptance_id);
  assert.equal(reclosed.accepted_at, accepted.accepted_at);
  const draft = preview();
  assert.equal(draft.ready, true, JSON.stringify(draft));
  assert.equal(draft.stories[0].head, reviewed.review_head);
  recordRelease(draft);
  move('testing');
  const published = move('done');
  assert.equal(published.acceptance_id, accepted.acceptance_id);
  assert.equal(published.published, true);
  assert.deepEqual(preview().stories, []);
});

test('manual closure rejects uncommitted and committed changes to a reopened story until reapproved', t => {
  const { tree, move, current, change, approve, preview } = setup(t);
  change('first');
  approve();
  const reopened = move('testing');
  const requiresReview = { status: 409, message: /test and accept it before marking Done/ };
  change('second');
  assert.throws(() => move('done'), requiresReview);
  git(tree.path, 'commit', '-am', 'Unreviewed correction');
  assert.throws(() => move('done'), requiresReview);
  assert.equal(current().status, 'testing');
  const reviewed = approve();
  assert.notEqual(current().acceptance_id, reopened.acceptance_id);
  const draft = preview();
  assert.equal(draft.ready, true, JSON.stringify(draft));
  assert.equal(draft.stories[0].head, reviewed.review_head);
});

test('refresh repairs an old status-only reclosure only when the reviewed worktree is unchanged', t => {
  const { story, legacyMove, current, change, approve, preview, migrate } = setup(t, true);
  change('accepted');
  const reviewed = approve();
  const original = current();
  legacyMove('testing');
  legacyMove('done');
  const stale = current();
  assert.notEqual(stale.acceptance_id, original.acceptance_id);
  assert.equal(stale.accepted_head, null);
  migrate();
  change('unreviewed');
  const blocked = preview();
  assert.equal(blocked.ready, false);
  assert.equal(blocked.blocker.story_id, story.id);
  assert.match(blocked.blocker.message, /does not match the integrated commit/);
  assert.equal(current().acceptance_id, stale.acceptance_id);
  change('accepted');
  const repaired = preview();
  assert.equal(repaired.ready, true, JSON.stringify(repaired));
  assert.equal(repaired.blocker, null);
  assert.equal(repaired.stories[0].acceptance_id, original.acceptance_id);
  assert.equal(repaired.stories[0].head, reviewed.review_head);
});
