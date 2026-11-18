# Permanently Delete Archived Stories Implementation Plan

**Goal:** Implement the approved archived-story deletion flow with explicit confirmation and ownership enforcement.

**Architecture:** Reuse the existing confirmation dialog with configurable labels. Route deletion through the store and both repositories; local SQLite cascades related records, and hosted Postgres enforces archived-only deletion through RLS.

**Tech Stack:** Angular, TypeScript, Node HTTP API, SQLite, Supabase/Postgres.

**Spec:** User-approved proposal on DP #10000066: archived stories only; irreversible confirmation; cancel preserves data; success closes the panel; remove notes, attachments, activity and Codex records; preserve archive/restore.

## Constraints

- Use the supplied isolated worktree and implement inline.
- No browser interaction or frontend test suites. Run backend tests, database checks and builds.
- Do not mark the story Done or edit it through MCP.
- Preserve existing project deletion, including cascade deletion of active stories.
- Delete database records, not physical worktrees or user source files.

## Review Focus

- Another owner's story and an unauthenticated request must be denied.
- An active or concurrently restored story must survive deletion attempts.
- Deletion must clear dependent data and retained note stream payloads.
- Missing stories must produce an error rather than a success notification.
- Cancel, pending edits and request failures must preserve a usable panel.

## Task 1: Backend deletion

- [x] Add `dev-server/delete-story.test.mjs`: API denies unauthenticated and active-story deletion; accepts archived story deletion; repeat deletion fails. Workspace tests verify ownership, cascade cleanup and unrelated-story preservation.
- [x] Run `node --test dev-server/delete-story.test.mjs` and observe missing-route/method failures.
- [x] Implement `Workspace.deleteItem(userId, id)` and `DELETE /api/items/:id`. Use a transaction with archive-state/ownership checks, delete retained note events and cascade dependent records.
- [x] Add a restrictive archived-only DELETE policy migration and database regression assertions in `scripts/test-database.mjs`; preserve existing ownership policy and project cascades.
- [x] Run focused backend and database checks.

## Task 2: Story panel flow

- [x] Add `deleteItem(id): Promise<void>` to repository implementations and store, preserving mutation epoch checks. The hosted repository must require a returned deleted row.
- [x] Make confirmation dialog title, cancel and confirmation labels configurable with existing defaults.
- [x] Add archived-only “Permanently delete story” and confirmation to `src/app/ui/item-panel.ts`; guard busy/removed state and preserve note drafts on cancel.
- [x] Wire the event through `src/app/app.html` to `App.deleteItem()`, closing only after successful deletion and displaying errors otherwise.
- [x] Run backend suite, Postgres checks, production build and `git diff --check`; review the diff. Leave frontend confirmation/cancel/error interaction to the user.


## Verification results

- Backend suite: 107 passed, 0 failed (outside sandbox for child-process fixtures).
- Postgres/PGlite database checks passed, including ownership, archived-only deletion and cascades.
- TypeScript static checking of spec sources passed; no frontend suites executed.
- Production build and production separation check passed. Build reports the 650 kB initial bundle warning (702.56 kB) and unconfigured Supabase environment.
- Final independent code review found no important actionable issues.
- Frontend confirmation, cancel, error display and archive refresh remain for user testing.
- Hosted migration is included in source; no hosted database was modified.
