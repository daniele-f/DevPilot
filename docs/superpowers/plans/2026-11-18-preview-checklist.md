# Preview checklist implementation plan

**Goal:** Show the source story's live acceptance checklist in a movable, minimizable preview panel and save checks to the main project.

**Architecture:** Keep normal preview APIs isolated. Add an authenticated source-card-only endpoint backed by the live database and existing Workspace validation/history. Use a checklist revision to reject stale writes. Render a separate Angular panel through a local provider, with polling, loading/error states and accessible controls.

**Tech stack:** Angular, Node HTTP API, SQLite, node:test.

- [x] Add backend integration coverage for live reads/writes, authentication, ownership, conflicts and snapshot isolation; run it and confirm failure before implementation.
- [x] Implement the scoped backend endpoint without enabling general live card writes or changing preview authentication.
- [x] Add the preview-only panel with bottom corner switching, minimize/restore, bounded scrolling and save/error feedback.
- [x] Run backend regression tests and an Angular build/static check. Leave frontend interaction and visual acceptance to the user.

Verification: 14 targeted backend tests pass across preview checklist/context/guard/isolation/session, acceptance checklist and server tests. Angular development build and `git diff --check` pass. The new integration test failed with HTTP 404 before the endpoint was implemented, then passed. Frontend suites and browser checks were not run.

## Review refinements

Move control follow-up: omit the move button from the template while either sidepanel is open, including when minimized. Keep the existing guarded switching and corner restoration. Compile and check the diff; user verifies disappearance/reappearance.

Item surface follow-up: give checklist labels the existing raised background, border, rounded corners and internal padding, separated by 8px. Use the hover background and accent border for hovered/focused labels. Verify with an Angular build and diff checks; user verifies surfaces, spacing and hover treatment.

Compact layout follow-up: use content width and tighter header padding when minimized while keeping controls at 32px. Center checkbox rows vertically and remove the previous checkbox top margin. Verify with an Angular build and diff checks; user checks compact sizing and single/multiline label alignment.

Sidepanel follow-up: pass the card/notifications open state from App to the checklist. Compute its displayed corner as left while either is open, disable and guard side switching, and preserve the manually selected corner for when both close. Keep minimize and checklist saving available. Verify compilation; leave interaction checks to the user.

Use an explicit row layout and fixed checkbox dimensions to override inherited form styles. Reuse `--ai-author` for Codex checks and `--accent` for user checks. Replace text arrows with destination-side panel icons from the shared icon component, and lower the minimize line without changing other uses of that icon.

- [x] Apply checkbox alignment, attribution colors and control icon refinements.
- [x] Re-run checklist backend coverage (5 passing tests) and whitespace checks. Visual verification remains with the user.
