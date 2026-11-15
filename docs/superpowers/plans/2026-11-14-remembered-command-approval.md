# Remembered Command Approval Implementation Plan

**Goal:** Remember exact command approvals per user, project and working folder across runs and restarts.

**Architecture:** Store explicit grants in local SQLite. Reuse only eligible command execution approvals; respond with the existing accept wire decision.

**Tech Stack:** Node.js, SQLite, Angular.

**Spec:** `docs/superpowers/specs/2026-11-14-remembered-command-approval-design.md` (approved).

## Constraints and review focus

Preserve existing changes. No browsers or frontend suites. Matching must retain arguments and whitespace, isolate users/projects/folders, survive restart, and exclude file/network/additional filesystem grants. Existing once/decline behavior must remain intact.

## Task 1: Persistent approval and panel choice

- [x] Add backend regression tests in `dev-server/codex-runs.test.mjs` for persistence and eligibility boundaries; run them and observe failure.
- [x] Add `025_codex_command_approvals.sql`, keyed by user, project, cwd and command with cascading foreign keys.
- [x] In `dev-server/codex-runs.mjs`, expose eligibility on pending requests, validate `acceptRemembered`, save explicit grants and reuse matching grants with an audit note.
- [x] In `src/app/core/codex-runs.ts` and `src/app/ui/codex-run-panel.ts`, add the response type and Always approve choice with scope explanation.
- [x] Run backend tests and production build. Review the changes against the approved design and hand off user testing steps.

Execution: implement in the existing workspace, as authorized by the user's instruction to continue. No unrelated changes will be committed.

Verification: initial persistence test failed because eligibility was absent, then passed after implementation. Focused Codex suite: 22/22 passed. Full backend suite: 51/51 passed outside the sandbox after the sandboxed lifecycle check stalled. Production build and production separation check passed outside the sandbox; initial bundle is 668.61 kB, exceeding the warning budget of 650 kB. Focused independent code review: no findings. No browsers or frontend test suites run.
