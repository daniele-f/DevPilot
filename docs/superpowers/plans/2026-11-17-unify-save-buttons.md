# Unify Save Buttons Implementation Plan

**Goal:** Implement DP #10000069's approved text-only description and note Save buttons.

**Architecture:** Share an editor action row and button styling in the existing item panel and global stylesheet. Keep persistence and keyboard handlers unchanged.

**Tech Stack:** Angular, TypeScript, CSS.

**Spec:** DP #10000069 description and approved brainstorm supplied with this task.

## Constraints

- Preserve title checkmark, note Cancel, save timing, and Ctrl+Enter.
- Frontend suites and visual checks belong to the user; use the production build and static review here.

## Task 1: Match editor actions

- [x] Place description Save beneath its editor in a shared action row; show Saving… from the existing saving signal.
- [x] Apply the same row and button classes to note editing, retaining Cancel.
- [x] Share left alignment, 8px editor spacing, and compact secondary button dimensions; remove the note form gap for this edit form only.
- [x] Update the existing frontend spec's description action selector for the new markup without running the suite.
- [x] Run `npm.cmd run build` and `git diff --check`; inspect the diff for unchanged save handlers and title controls.

## Verification evidence

Production build and separation verification passed. Initial bundle is 666.72 kB against a 650 kB warning budget. Build configuration reports Supabase is not configured. Diff check passed; save methods, quick-accept bindings, Cancel, and title markup are unchanged. Frontend suites were not run as instructed; visual and interaction acceptance remain with the user.

## User verification

Compare description and note Save buttons, including saving states. Exercise Cancel, title confirmation, and Ctrl+Enter in both editors.
