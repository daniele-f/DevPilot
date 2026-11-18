# Automatic text rewriting implementation plan

Goal: Let users disable automatic Codex card text changes while retaining manual AI rewriting.

Design: Store a disabled-by-default preference per project, matching the existing project settings scope. Preserve explicit saved choices. Add a checkbox under Settings > AI connections. Read the current preference when applying every automatic card update, so active runs respect changes immediately. Suppress automatic rewriting instructions when disabled. Manual rewrite requests remain independent. Keep Initialization as a plain heading with a separate guide disclosure and numbered setup steps; remember its disclosure state on this device, initially expanded.

- [x] Add backend regression tests for the preference and automatic update enforcement; observe failures.
- [x] Add a local database migration, validated owner-authorized API, and run instruction/application guards.
- [x] Add the typed client method and Settings control following the existing asynchronous settings component pattern.
- [x] Run backend tests and the production build. Leave frontend interaction and acceptance to the user.

## Approved shared project selector

- [x] Add one sticky Project dropdown to Settings, populated from the workspace's active projects.
- [x] Keep a separate Settings project selection that refreshes all project settings together without changing the sidebar or board project. Opening Settings starts with the sidebar project; reloading Settings restores its saved selection. Persist both project selections in account-scoped panel state, accepting older snapshots without the new field.
- [x] Remove repeated project labels and instructions to leave Settings. Keep Appearance device-wide.
- [x] Offset section navigation for the sticky selector and verify with the production build and diff checks. Frontend interaction stays with the user.
