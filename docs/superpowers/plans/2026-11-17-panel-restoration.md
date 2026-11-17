# Panel Restoration Implementation Plan

> Execute inline in the existing story worktree using superpowers:executing-plans.

**Goal:** Restore the current account's project and supported open panels after reload.

**Architecture:** A validated, versioned localStorage snapshot stores identifiers
and flags. App restores it after workspace load, then enables reactive persistence.
Explicit links bypass saved panels. Account guards prevent stale asynchronous work.

**Tech Stack:** Angular signals, TypeScript, browser localStorage.

**Spec:** `docs/superpowers/specs/2026-11-17-panel-restoration-design.md`

## Global Constraints

- No browsers, manual UI verification, or frontend test-suite execution.
- No draft form values or confirmation dialogs in saved state.
- No MCP writes to the story; integration records progress and handoff.

## Review Focus

- Initial empty signals must not overwrite saved panels before workspace loading.
- Account changes during project loading must not restore another account's state.
- Closing a panel must persist a closed state rather than retain opening history.
- Explicit story and Settings links must override saved project/panel state.
- Missing entities, corrupt JSON, and blocked storage must permit normal startup.

### Task 1: Persist and restore panel state

**Files:** create `src/app/core/panel-state.ts`; modify `src/app/app.ts` and `src/app/app.html`;
add coverage in `src/app/app.spec.ts` and `src/app/core/panel-state.spec.ts`.

**Interfaces:** `readPanelState(userId: string): PanelState | null` and
`writePanelState(userId: string, state: PanelState): void`, with version 1,
projectId, storyId, settingsSection, connectionProjectId, activityOpen, shortcutsOpen.

- [x] Add regression specifications before product code for saved panels, closed
  state, account isolation, missing entities, explicit links, and storage failure.
  Leave frontend execution to the user per project policy.
- [x] Implement validated storage helpers with caught storage exceptions.
- [x] Restore after account workspace load and consolidate initial link handling;
  enable persistence only after successful initialization for that account.
- [x] Run `npm run build`, TypeScript spec compilation, and `git diff --check`.
  Expected: successful compilation/build and no whitespace errors.
- [x] Review the diff against the approved scope and hand off concise user checks.

## Verification and review

- `npm.cmd run build`: passed, including production separation verification.
  Initial bundle warning: 665.24 kB exceeds the 650 kB warning budget.
  Build configuration reports Supabase is not configured in this worktree.
- `node node_modules/typescript/bin/tsc -p tsconfig.spec.json --noEmit`: passed.
- `git diff --check`: passed.
- Frontend specifications were written before implementation but deliberately
  not executed, per project policy; no runtime or visual acceptance is claimed.
- Read-only independent review found an initial-load Retry gap. Startup and Retry
  now share `loadWorkspace()` with a load version and account guard; a regression
  specification covers failure, Retry, restoration, and subsequent close saving.
- User checks remain: reload each supported panel, close and reload, navigate an
  explicit link, switch accounts, and retry a temporarily unavailable workspace.

## Follow-up: Board, List, and Archive selection

- [x] Extend regression specifications for selection restoration, tab changes,
  account isolation, explicit-link priority, invalid values, and older snapshots.
- [x] Save `view` and `archived` with panels; validate the fields and default older
  snapshots to Board. Reset the selection on account changes and restore only
  after saved project/story validation.
- [x] Run production build, TypeScript spec compilation, and whitespace checks.
  Build passed with a 665.51 kB initial bundle against the 650 kB warning budget.
  Frontend specifications remain unrun per project policy.
- User testing: select Board, List, and Archive in turn and reload each; repeat
  with a story open, then switch accounts to check selection isolation.
