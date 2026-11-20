# Preview Activities Implementation Plan

**Goal:** Implement the approved brainstorm for story #10000129: preview lifecycle activities instead of notes, including stored-note conversion.

**Architecture:** Use a dedicated `preview` activity with lifecycle status as its field and the original message as its value. SQLite migration converts only known Codex-authored preview note formats. Existing timeline filters handle the new activity type.

**Tech Stack:** Node.js, SQLite migrations, Angular/TypeScript.

**Constraints:** Preserve original authors, timestamps, links and diagnostics. Preserve user notes. No browser verification or frontend test suites. Work in the supplied worktree; proceed without another approval gate.

## Review focus

- User notes containing identical preview text must remain notes.
- Migration must not create removed-note history or duplicate activities.
- Rejected duplicate preview starts must not record a new starting event.
- Preview activities must refresh open timelines.
- Preview URLs must allow only HTTP(S) before binding links.

## Task 1: Persist and migrate preview activities

- [x] Add backend regression tests for the four lifecycle states, migration metadata, duplicate prevention, user notes, and live refresh revisions; run to observe failures.
- [x] Add migration `034_preview_activities.sql`, converting known automated note formats while suppressing synthetic removal history and retaining note-stream deletes.
- [x] Update `CodexRuns` to write preview activities and `CardPreviews` to emit starting only after start validation succeeds.
- [x] Run focused backend tests.

## Task 2: Render and verify

- [x] Extend `Activity`, activity labels/details, and preview link rendering in the item panel.
- [x] Run backend suite and production build/static checks. Review the diff and record results; leave visual/filter/link interaction acceptance to the user.


## Verification

Backend suite: 140/140 passed using node --test dev-server/*.test.mjs. Production build and separation check passed using npm run build (outside sandbox after Angular path access was denied). Build warnings: initial bundle exceeds 650 kB budget; Supabase is not configured. git diff --check passed. Frontend suites and browser checks were not run; Activities/Notes filtering, tooltips, and link interactions await user testing.
