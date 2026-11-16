# Settings navigation refinement implementation plan

**Goal:** Implement the latest approved DP #10000023 revision on top of the existing account and Settings implementation.
**Architecture:** Preserve existing account actions and Settings controls. Use the workspace scroll container and section heading geometry for passive navigation selection; keep focus unchanged.
**Tech Stack:** Angular, TypeScript, CSS.
**Spec:** Latest approved story description and brainstorm revision supplied in this run.

## Constraints and review focus
No browsers or frontend suites. Preserve existing AI, theme persistence, reduced motion and project-view restoration. Check short/non-scrollable pages, bottom clamping, resizing, deferred content loading and cleanup when Settings closes. Visual interaction remains user-owned.

## Tasks
- [x] Remove sidebar theme shortcut; shorten profile button; constrain account menu and layer it above the exiting Settings title.
- [x] Widen shortcuts dialog and separate each definition-list row.
- [x] Track section headings against the upper quarter of workspace-content, with a bottom-of-scroll override only on scrollable pages. Listen to scroll and resize/content changes without focusing controls; clean up on Settings destruction.
- [x] Run production build, TypeScript noEmit and git diff --check; review diff and hand off frontend checks.

## Execution decisions
Implement in the current isolated story worktree. Frontend test execution is excluded by project instructions; verify compilation/static checks and leave interaction criteria pending.

Verification: production build and production separation verification passed; TypeScript noEmit and git diff --check passed. Frontend interaction remains pending user testing. Self-review included collapsed-sidebar menu sizing, observer cleanup and non-scrollable bottom handling.
