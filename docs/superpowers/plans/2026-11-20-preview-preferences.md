# Preview preferences implementation plan

**Goal:** Remember checklist docking side and notes order across preview ports and sessions.

**Architecture:** An authenticated preview-only API stores two boolean display preferences per user in the live workspace SQLite database. Preview content remains in its snapshot. Angular uses a shared preference service; normal workspaces retain existing timeline storage. Temporary checklist docking caused by an open side panel does not save a preference.

**Constraints:** No browser verification or frontend test suites. Do not change story fields through MCP.

- [x] Add backend API tests for cross-preview persistence, restart persistence, authentication, validation, partial updates, and user isolation; observe failure.
- [x] Implement a narrowly scoped preview preference store and GET/PATCH endpoint. Create its independent table lazily so previews also work against a main process started before this change.
- [x] Add an Angular API token and shared preference service, restoring on preview identity/authentication changes and protecting local edits from late reads. Wire checklist side and notes order to it.
- [x] Run backend regression tests and static compilation/build checks. Review the diff and hand off frontend verification.

**Review focus:** Concurrent partial updates must preserve the other preference; delayed reads must not undo user input; account changes must not leak preferences; side-panel docking must not overwrite the saved side; unavailable storage/API must preserve usable controls.

**Verification:** New API test failed with 404 before implementation, then passed. Full backend suite: 138 passed. Development and production builds passed; production warns that its 739.28 kB initial bundle exceeds the 650 kB warning budget. Author reviewed API scoping, partial updates, late-read protection, nullable production authentication, and temporary docking. Frontend suites and browser verification were not run; user verification remains pending.

