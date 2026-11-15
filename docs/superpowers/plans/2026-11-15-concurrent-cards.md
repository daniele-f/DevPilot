# Concurrent cards implementation plan

**Goal:** Run cards independently in Git worktrees, preview their results and merge only a tested, explicitly approved version.

**Architecture:** Keep existing per-card RPC sessions. Persist a worktree record separately from run history. A focused Git service creates/reuses branches and prepares a committed result containing the current target branch. Managed integration uses fast-forward only with exact source/target validation. A preview service owns each child process and port.

**Constraints:** Preserve existing workspace changes. No browser control or frontend test suites. Completion hands off to the user without merging or marking Done. Independent sessions, no shared coordinator.

- [x] Add backend tests for worktree isolation, reuse, dirty target preservation, merge preparation, stale approvals and conflicts.
- [x] Implement persisted worktree lifecycle and per-card run locking; retain existing conversation and approval behavior.
- [x] Add managed previews with independent ports, bounded diagnostics and owned process cleanup.
- [x] Expose preview and prepare/approve/manual-merge actions in the card panel.
- [x] Run backend tests, build and static checks; provide user testing steps.

Review focus: duplicate starts during filesystem validation; target changes after testing; uncommitted conflict resolutions; preview launch failures/cleanup; ownership validation on every action.

Execution ruling: proceed inline under the user's explicit implementation request. Extend the existing dirty working folder without staging or committing unrelated work. Test Git mutations only in temporary repositories.

Review rulings: previews install private npm dependencies rather than linking to the main installation. Dependency manifests, lockfiles and npm configuration invalidate the installation stamp. IPC disconnect stops preview descendants after API failure; normal command completion disconnects the worker so failure is immediately observable. Production build passes with a 701.13 kB initial bundle warning (650 kB warning threshold). Frontend testing remains with the user.

Final verification: `npm run test:local` passes all 87 backend checks. Production build and production separation checks pass. Preview worker syntax checks and `git diff --check` pass. DevPilot preview sessions use separate cookies as well as database snapshots. No frontend test suite or browser verification was run.

User handoff: restart DevPilot; run two cards and check independent stop/resume and previews. Prepare a card after committing/stashing main-folder edits, restart its preview, test, and explicitly approve the merge. Check manual merge mode and rejection after source/target changes. Existing uncommitted workspace work was preserved.
