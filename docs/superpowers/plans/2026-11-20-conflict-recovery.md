# Conflict recovery implementation plan

> Execute inline using the executing-plans skill. Design approval authorizes implementation under AGENTS.md.

**Goal:** Recover conflicted card preparation through Codex with a backup and user retesting.
**Architecture:** Extend CardWorktrees with conflict snapshots; extend the existing start action and completion lifecycle; expose recovery alongside preparation.
**Tech stack:** Node, Git, SQLite, Angular, TypeScript.
**Spec:** ../specs/2026-11-20-conflict-recovery-design.md

## Constraints

Preserve unfinished changes and existing permissions. No browser checks or frontend suites. No automatic final merge. Project-wide automatic recovery is deferred.

## Tasks

- [x] Add real-Git backup tests for conflicting files, binary/untracked files, deleted paths, staged index and merge metadata; reject clean worktrees. Watch tests fail, implement `CardWorktrees.conflicts(card)` and `backupConflicts(card)`, rerun.
- [x] Add backend recovery lifecycle coverage: ownership, manual mode, duplicate/active runs, failed backup, current story context, ambiguity, unresolved/unstaged results and successful preparation without merge. Watch new tests fail, implement `resolve_conflicts` start action and guarded post-exit retry.
- [x] Add workspace conflict state and recovery button using existing start flow without consuming the follow-up draft. Type-check app and specs; leave frontend suites to the user.
- [x] Run backend suite, production build and whitespace checks. Review whole diff, record results and hand off the card in testing to the user.

## Review focus

Backup failure must prevent launch; symlinks must never cause copying outside the worktree; duplicate starts must not race backup/launch; interrupted or superseded runs must not prepare; unresolved or unstaged resolutions must not commit. Tests belong to their owning backend task.

## Execution record

Design and plan recorded from the approved chat. Changes moved to the native worktree on codex/conflict-recovery; original checkout verified clean.

Backup and recovery entry points were tested failing before implementation. Recovery coverage includes compatible resolution, ownership/manual-mode guards, duplicate requests, interruption, ambiguity, failed checks, unstaged/unresolved changes and superseded runs.

Independent whole-diff review found three issues, all fixed with failing-then-passing regressions: backup directory exclusion, leading whitespace in filenames, and stale failure handoffs. No findings deferred.

Final verification: 157/157 backend tests; application and spec TypeScript checks; production build; JS syntax and whitespace checks passed. Existing bundle-size warning remains. No browsers or frontend suites run. The new recovery action requires the feature backend in the main workspace; previews intentionally block integrations.
