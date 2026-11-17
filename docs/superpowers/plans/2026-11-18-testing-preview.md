# Testing preview compatibility implementation plan

**Goal:** Keep Prepare for testing loading through preview startup when the running API predates automatic preview startup.

**Scope:** DP #10000106. The existing API process survives backend edits, while the frontend can update. Older prepare responses contain a prepared worktree and a stopped preview. The client must explicitly start that preview. Newer APIs already start it.

1. Add client regression cases in `src/app/core/codex-runs.spec.ts` for stopped/missing previews, existing startup, failed startup, unsuccessful preparation, and startup request failures. Frontend tests are user-owned: write them but do not run them.
2. Update `LocalCodexRuns.workspaceAction` to await preparation and start a preview only for a successfully prepared workspace with a stopped or absent preview. Return the authoritative startup response; preserve errors and all other actions.
3. Run TypeScript/Angular static checks and backend preview lifecycle tests. Leave visual and frontend interaction criteria for the user.

No browser access, live API restart, merge, or card acceptance is part of implementation.
