# Activity summaries implementation plan

Goal: Implement the approved DP #10000111 summary wording while preserving the delayed Git-style tooltips.

Architecture: Keep summary generation in `src/app/core/activity.ts`, shared by the timeline and tooltip. Match checklist entries by label first (prefer identical checked state for duplicates), then pair remaining entries in order as label edits. Count remaining entries as additions/removals. Entries have no stable IDs, so simultaneous replacements cannot be distinguished from renames.

- [x] Add destination type wording and checklist change counts with singular/plural nouns and combined clauses. Metadata-only or reorder-only updates retain the generic summary.
- [x] Review empty lists, duplicates, reordered lists, label and checked-state edits, and combined changes. Preserve existing tooltip files and worktree changes.
- [x] Run `npm.cmd run build` (includes production separation verification) and `git diff --check`. Frontend suites and interaction checks remain with the user per project instructions.

Verification: Build and production separation check passed on 2026-11-18. Existing initial bundle warning: 677.53 kB versus 650 kB budget. `git diff --check` passed. Self-review completed; frontend tests were not run under project restrictions. Sandbox path access initially prevented the build; the approved unrestricted rerun passed.

User review: Change a type; add/remove/rename/check/uncheck checklist entries, including several operations in one update. Hover their activities to inspect individual details and verify delay, focus, Escape and scrolling.
