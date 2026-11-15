# Automatic card descriptions implementation plan

Approved scope: improve titles and descriptions after requirements are confirmed or during implementation when brainstorming is skipped. Preserve user details and record Codex-authored before/after history. Refresh only for confirmed scope changes.

Approach: reuse structured agent output and the existing workspace history writer. Accept optional card updates in progress and final messages, in both modes. Compare each field against the run snapshot to preserve concurrent user edits. No separate model call or UI changes are needed.

- [x] Add backend regression coverage for updates, history, validation, no-ops and concurrent edits; observe failures.
- [x] Extend agent output schema/instructions and apply updates through the existing workspace writer.
- [x] Run backend suite and build. Leave interaction and visual acceptance to the user.

Verification: all 69 backend tests passed; production build and separation check passed (bundle budget warning). Four new tests cover real SQLite history and both agent message paths. Frontend acceptance remains pending.
