# Preview checklist implementation plan

**Goal:** Show the source story's live acceptance checklist in a movable, minimizable preview panel and save checks to the main project.

**Architecture:** Keep normal preview APIs isolated. Add an authenticated source-card-only endpoint backed by the live database and existing Workspace validation/history. Use a checklist revision to reject stale writes. Render a separate Angular panel through a local provider, with polling, loading/error states and accessible controls.

**Tech stack:** Angular, Node HTTP API, SQLite, node:test.

- [x] Add backend integration coverage for live reads/writes, authentication, ownership, conflicts and snapshot isolation; run it and confirm failure before implementation.
- [x] Implement the scoped backend endpoint without enabling general live card writes or changing preview authentication.
- [x] Add the preview-only panel with bottom corner switching, minimize/restore, bounded scrolling and save/error feedback.
- [x] Run backend regression tests and an Angular build/static check. Leave frontend interaction and visual acceptance to the user.

Verification: 14 targeted backend tests pass across preview checklist/context/guard/isolation/session, acceptance checklist and server tests. Angular development build and `git diff --check` pass. The new integration test failed with HTTP 404 before the endpoint was implemented, then passed. Frontend suites and browser checks were not run.
