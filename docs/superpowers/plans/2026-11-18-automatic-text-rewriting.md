# Automatic text rewriting implementation plan

Goal: Let users disable automatic Codex card text changes while retaining manual AI rewriting.

Design: Store an enabled-by-default preference per project, matching the existing project settings scope. Add a checkbox under Settings > AI connections. Read the current preference when applying every automatic card update, so active runs respect changes immediately. Suppress automatic rewriting instructions when disabled. Manual rewrite requests remain independent.

- [x] Add backend regression tests for the preference and automatic update enforcement; observe failures.
- [x] Add a local database migration, validated owner-authorized API, and run instruction/application guards.
- [x] Add the typed client method and Settings control following the existing asynchronous settings component pattern.
- [x] Run backend tests and the production build. Leave frontend interaction and acceptance to the user.
