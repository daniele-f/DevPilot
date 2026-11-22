# Brainstorm Approval Implementation Plan

**Goal:** Approved brainstorms move to To Do and wait for a separate start action.
**Architecture:** Handle approval in the backend before creating a run or worktree. Close the discussion and clear its pending proposal, preserving messages for later implementation.
**Tech Stack:** Node.js, SQLite, backend node:test suite.
**Approved scope:** User confirmed approval must wait for a separate implementation start.

### Task: Change the approval handoff
- [x] Update the backend approval regression to assert To Do, user ownership, no new run/worktree, closed discussion, and rejection of repeated approval.
- [x] Run the regression and confirm it fails against the old automatic start.
- [x] Add the early approval handoff in `dev-server/codex-runs.mjs` and update brainstorm instructions.
- [x] Verify a separate start receives the approved discussion and additional approval context.
- [x] Run backend tests and static checks. Leave board interaction verification to the user.
