# Auto capitalise titles implementation plan

**Goal:** Capitalise the initial letter of newly saved or edited card titles, preserving all remaining casing and untouched titles.

**Approved design:** Apply on save, not during typing. Do not backfill existing titles. Keep existing whitespace and length validation. Use the existing Angular and local SQLite save paths without new dependencies or schema changes.

## Steps

- [x] Add backend regression coverage for creation, title edits, casing preservation, Unicode, validation, and unrelated saves of legacy titles. Confirmed failing before implementation, passing afterward.
- [x] Normalise titles in local persistence only on creation or a changed title. Add title-specific client validation at new-card submission and title-edit confirmation; keep generic item validation unchanged.
- [x] Run backend regression tests, a development build, and diff checks. Leave frontend suites and interaction testing to the user.

## Review focus

Full-card payloads must not capitalise an unchanged legacy title. Cancelled edits must not persist. Capitalisation must not bypass the 200-character limit when Unicode uppercase expands. Existing acronyms and internal casing must survive.

## Verification

Backend suite: `node --test dev-server/*.test.mjs`, 99 passed. Development build passed after rerunning outside the sandbox to resolve directory access errors. Diff whitespace check passed. Reviewed the save, retry, cancellation and unrelated-field paths. UI checks remain with the user.
