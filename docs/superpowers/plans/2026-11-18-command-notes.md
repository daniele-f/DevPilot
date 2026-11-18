# Command notes implementation plan

**Goal:** Format commands in new and existing Codex permission notes as code.

**Design:** Use fenced Markdown for new approval notes. Adapt known legacy automatic and remembered approval messages when notes are read, keeping stored audit records intact. Ordinary prose remains unchanged. Choose fences longer than any backtick run in the command so multiline commands remain literal.

**Approaches:** A database rewrite would change historical audit data. A frontend-only fix would leave API consumers with inconsistent note content. Backend generation plus a read adapter covers old and new notes without a migration.

**Tech stack:** Node backend, SQLite, existing Markdown rendering.

- [x] Add failing backend tests for legacy note reads and command preservation.
- [x] Add shared command fencing and legacy normalization; wire note reads and approval generation.
- [x] Run backend regression tests and production build. Leave UI acceptance to the user.

**Verification:** Two focused command-note tests and eight related approval/permission backend tests passed. Added assertions also passed for stored remembered and pending command blocks. Production build passed with an initial-bundle budget warning. The broader Codex suite was interrupted when its unrelated preview-lifecycle test stalled; targeted tests completed. No frontend suites or browser checks were run.
