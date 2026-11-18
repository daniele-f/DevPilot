# Missing story title implementation plan

**Goal:** Replace missing-title errors with a dialog that can suggest an AI title from the description.

**Architecture:** Add a focused Angular dialog using the existing Codex rewrite service's description-to-title capability. Apply only its title result, leaving the description and save action under user control.

**Constraints:** No browsers or frontend test suites. No new AI provider or credentials. Reuse existing dialog styling, focus trapping and cancellation API. Work in the supplied isolated worktree.

- [x] Add a dialog with generation, preview, use-title and manual-entry actions. Handle empty descriptions, unavailable AI, failed requests, cancellation and component destruction.
- [x] Intercept blank and whitespace-only titles in story creation and title editing. Keep underlying sheet inert while the dialog is open; restore title focus when it closes.
- [x] Run the production build, existing backend rewrite tests and diff checks. Leave all interaction criteria for user testing.

**Review focus:** No automatic save or description rewrite; no late result after cancellation; empty-description guidance; title length validation; no nested active focus traps.

**Verification:** Existing backend rewrite and trusted preview tests: 16 passed. Production build and production separation check passed; build reports the 650 kB initial-bundle warning and missing production Supabase configuration. No frontend suites or browsers used. Frontend acceptance remains pending.
