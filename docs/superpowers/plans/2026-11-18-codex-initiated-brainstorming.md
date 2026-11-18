# Codex-Initiated Brainstorming Implementation Plan

> Execute inline with superpowers:executing-plans. The existing DevPilot worktree provides isolation.

**Goal:** Let Codex propose brainstorming and enter it only after explicit user approval.

**Architecture:** Extend proposal attention with an optional `proposal_action: 'start_brainstorm'`. Reuse `approve_proposal`, routing approved brainstorming requests into the existing read-only discussion workflow. Missing metadata preserves legacy proposal behavior.

**Tech Stack:** Node.js backend, SQLite, Angular/TypeScript.

**Spec:** User-approved design in DP #10000124: explain the need, show Start brainstorming, retain the lane until approval, preserve ticket context, and keep ordinary replies and implementation approvals working.

## Global Constraints

- No browser use or frontend test suites. Backend tests, builds and static checks are allowed.
- Do not mark the ticket Done or edit it through MCP.
- Approval is explicit; never infer it from prose.

## Review Focus

- Missing metadata must retain existing proposal approvals.
- Invalid or misplaced action metadata must not enable a transition.
- Ordinary replies must remain in implementation mode.
- Approval must survive a server restart and preserve the reason/context.
- A proposal emitted during Brainstorm must not restart Brainstorm.

### Task 1: Explicit proposal action and backend transition

**Files:** `dev-server/codex-runs.mjs`, `dev-server/codex-runs.test.mjs`, `dev-server/fixtures/codex-app-server.mjs`.

- [x] Add backend tests for requesting, replying without approval, restarting, and approving brainstorming; include prompt/context and read-only mode assertions.
- [x] Run the new tests and confirm failure for the missing action metadata.
- [x] Extend output schema, instructions and attention validation; route approved requests through the existing Brainstorm startup. Preserve legacy approvals and reject invalid action metadata.
- [x] Run the backend regression suite.

### Task 2: Approval label and verification

**Files:** `src/app/core/codex-runs.ts`, `src/app/ui/codex-run-panel.ts`.

- [x] Add the optional proposal action to the client type and label that approval Start brainstorming.
- [x] Run production build/static checks; leave frontend interaction verification to the user.
- [x] Review the diff and record verification and user testing steps.

## Verification

- RED: both new backend tests failed on missing action persistence/validation before implementation.
- GREEN: `node --test dev-server/*.test.mjs`: 136 passed, zero failures.
- `npm.cmd run build`: passed with elevated filesystem access after sandbox directory-read failures. Initial bundle warning: 728.92 kB against 650 kB budget. Production separation check passed.
- Independent code review found no actionable issues. Frontend suites and browser checks were not run.
- User checks: start work on an ambiguous ticket; confirm the proposal explains why and shows Start brainstorming without changing lane. Send an ordinary reply, then approve a renewed proposal; confirm the Brainstorm discussion opens with context preserved. Check an ordinary implementation proposal still shows Approve proposal.
