# Story Codex Workspace Implementation Plan

**Goal** — Implement the approved full-screen Brainstorm, Build, and Review concept for DevPilot story #10000213.

**Architecture** — Keep one live Codex run controller per open story. Present its existing actions in stage-specific layouts, with a shared next-action summary on the card. Opening the workspace keeps the existing card mounted so its form, notes, scroll position, and side-panel or fullscreen preference can be restored.

- [x] Derive the next action from the saved story, run, pending requests, and text proposal. Reuse the summary component in the showcase.
- [x] Make story content readable on open. Move editing metadata, notes, and related content behind explicit controls. Route the next action and historical brainstorm links to their destination and restore focus on return.
- [x] Present the existing conversation and proposal in Brainstorm, decision and run progress in Build, and handoff, preparation, preview, feedback, and tested-version acceptance in Review. Preserve the existing permission and version checks.
- [x] Compile the production application, check Git whitespace, and run the backend worktree tests.

Frontend suites and browser verification are reserved for the user. Test focus restoration, replies across stage switches, older runs without structured attention, pending permissions, and worktrees with missing or stale previews during user acceptance.

The production build, static TypeScript checks, and 13 backend worktree tests passed. The backend tests needed a retry outside the sandbox because Git and Node resolved the sandbox’s temporary path with different casing.
