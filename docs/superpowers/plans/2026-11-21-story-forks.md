# Story forks implementation plan

> Execute inline using the executing-plans and test-driven-development skills. The user approved the design and authorized implementation.

**Goal:** Explore another direction from a story's current code in an independent story, branch and worktree.

**Architecture:** Extend local managed worktrees with a fork operation and persisted source relationship. Reuse the story panel for editable fork defaults and the existing prepared-version merge safeguards for destination selection.

**Tech stack:** Angular, Node.js, SQLite and Git.

**Spec:** Approved brainstorm for #10000149: editable title/description; unchecked criteria without evidence; fresh notes/history; visible source link; explicit committed/current-code choice; source unchanged; merge into source story or project branch by user choice.

## Constraints and review focus

- No browsers or frontend test suites. Run backend tests and build/static checks.
- Preserve the source index, working files and HEAD, including staged/unstaged edits, binary and untracked files, and deletions. Ignore ignored files. Reject unresolved conflicts and unsupported submodules rather than silently lose work.
- Reject active source writers and unauthorized/missing worktrees. Persist lineage independently of source deletion.
- Changing merge destination invalidates prior preparation and approval. Require clean, unchanged destination at merge; reject active destination writers.
- Do not edit this story's fields or status through MCP. DevPilot records progress and handoff.

## Task 1: Independent Git forks

Files: `dev-server/card-worktrees.mjs`, `dev-server/card-worktrees.test.mjs`.

- [x] Add failing backend tests for committed-only forks, dirty snapshots, source preservation, and selecting/merging into a source worktree.
- [x] Extend `create(folder,itemId,projectId,startPoint='HEAD')`; add `fork(source,itemId,projectId,includeUncommitted)` and cleanup on failure.
- [x] Snapshot dirty files without modifying the source index, using an alternate index and Git objects; retain changes as uncommitted files in the fork.
- [x] Permit a validated target worktree path independent of repository root, preserving approval checks.
- [x] Run `node --test dev-server/card-worktrees.test.mjs`.

## Task 2: Persistent fork API and integration

Files: new local migration, `dev-server/codex-runs.mjs`, `dev-server/server.mjs`, new `dev-server/story-forks.test.mjs`.

- [x] Add failing API tests for lineage, defaults, fresh records, permissions, invalid choices and active-writer rejection.
- [x] Add `POST /api/items/:id/fork`, validating editable content and explicit snapshot choice. Create the worktree and records atomically where possible; clean failed Git artifacts.
- [x] Store source ID/number and project destination metadata. Expose lineage in item reads and worktree state before the first run.
- [x] Add destination selection to prepare; preserve the selected destination through merge, reject a changed choice at approval, and invalidate target story preparation after receiving a merge.
- [x] Run targeted backend tests.

## Task 3: User flow and handoff

Files: `src/app/core/models.ts`, `src/app/core/codex-runs.ts`, `src/app/ui/item-panel.ts`, `src/app/ui/codex-run-panel.ts` and app wiring as needed.

- [x] Add Fork story action and editable form with required snapshot choice, cancel, busy/error handling, and navigation to the created story.
- [x] Display the source-story link. Carry criteria unchecked; no source notes/history.
- [x] Let forks choose project or source-story destination before preparation; display the selected destination during approval.
- [x] Run backend regression tests, production build and `git diff --check`. Leave all interaction/visual criteria for the user.

## Execution ledger

### Follow-up: linked source in the fork description

The supplied screenshot confirmed the fork dialog used a plain textarea. Reuse `MarkdownField` and `RichMarkdownEditor` from the story editor so source-card references render as hyperlinks while the description stays editable and continues saving Markdown through the existing model. Keep the fork defaults, snapshot selection and backend unchanged. Verify with the production build and static diff checks; interaction and visual acceptance remain user-owned.

Verification: production build and production-separation check passed with the existing bundle-size warning; `git diff --check` passed. Focused code review found no important gaps. No browsers or frontend test suites were run.

### Approved follow-up: clearer defaults and conditional code choice

The latest user note supersedes the original always-visible snapshot question.

- [x] Persist each new branch's creation commit in `codex_worktrees.creation_head`; recover legacy creation commits from the branch-creation reflog. If that record is unavailable, conservatively treat progress as present rather than silently exclude work.
- [x] Add backend fork-options coverage for no commits, clean committed progress, and dirty committed progress; verify inherited commits do not count and later project-branch movement does not change the baseline.
- [x] Add `GET /api/items/:id/fork` for defaults and current choice requirements. POST recalculates state, includes dirty work automatically before any branch commits, uses HEAD for clean branches, and defaults to Include when a choice exists. Reject stale dialog state so a previously hidden choice cannot silently exclude new work.
- [x] Suggest `Fork of: <previous title>` and `This is a fork of #<ID>\n\n<old description>`, retaining editability and existing size validation.
- [x] Load options in the dialog with loading/retry states; show the user's exact question and Include/Exclude wording only for committed progress plus dirty files, with Include selected.
- [x] Run affected backend tests, production build and static diff checking; leave browser and frontend suites to the user.

Follow-up verification: 69/69 affected backend checks passed in the sequential run outside the sandbox, including automatic snapshot selection, creation-baseline recovery, stale-dialog rejection, and existing merge/preview safeguards. Production build and separation verification passed with the bundle-size warning. Independent review found no important gaps. Frontend interaction and visual acceptance remain with the user.

- Initial scope reconciled against every supplied brainstorm message; the final proposal is approved.
- Task 1: implemented; 11 worktree tests passed. A further regression caught staged files matching .gitignore; fixed by preserving explicit staged paths, then verified the regression passes.
- Task 2: implemented; five fork tests pass, covering persistence, validation, destination reset, source deletion, rollback and authenticated HTTP routing. Preview guard also blocks the new mutation.
- Task 3: implemented; final production build and production separation check passed. Browser and frontend tests remain user-owned.
- Regression verification: 165/166 passed in the full sequential backend run. Its sole failing upgrade assertion compared whole rows across schema changes; it now compares every original column and asserts null lineage defaults. That test and the overview test passed on rerun. Final worktree suite: 12/12; fork/preview checks rerun after review fixes.
- Review: independent code review identified source-owned image URLs as a fork-independence defect. Referenced local Markdown images now copy transactionally under the fork; source-note history is not copied. Regression covers deduplication, external URLs, and surviving source deletion. Focused reviewer confirmed the fix.
- Ruling: choosing a destination occurs before preparing its tested version, because changing it at final approval would invalidate what the user tested. The selected branch remains visible through approval.
- Ruling: source deletion retains its number as lineage; a previously selected source destination becomes unavailable and the user must select the project destination.
