# Confirmed AI text implementation plan

**Goal:** Prevent repeated AI rewrites of confirmed text until a meaningful edit.

**Architecture:** Compare current text against the most recently confirmed AI output, trimming and collapsing whitespace. The shared rewrite control owns its normal replacement baseline; the item panel also retains title and description baselines so dialog confirmations and remounted title editors share the same state.

**Tech Stack:** Angular signals and TypeScript; existing Codex rewrite API.

**Spec:** DP #10000121 approved brainstorm supplied in this session.

## Constraints

- Use the existing isolated worktree and preserve its pending dialog changes.
- No browsers or frontend test suites; verify through builds and static checks.
- No additional approval gate, service changes, credentials, or automatic saving.

## Tasks

- [x] Add whitespace-normalized comparison and a confirmation baseline to RewriteText; disable both the button and handler when unchanged. Show “Edit this text to use AI again.” as disabled-state guidance.
- [x] Retain independent title/description confirmations in ItemPanel, including confirmations from the missing-title dialog. Clear baselines when switching stories, preserve them across editor remounts and creation.
- [x] Run production build, backend rewrite checks and diff checks. Review cancellation/error paths to ensure they do not record confirmations.

## Review focus / user testing

Verify spaces/tabs/newlines do not unlock; a character edit unlocks; undo relocks; title/description are independent; title editor remounts preserve the lock; cancellation/errors never create a lock. Existing Confirm/Create Story behavior stays intact.

## Execution notes

Cancellation focus correction: the close handler unconditionally targets the title. Choose the description instead when both current draft fields are blank after trimming; retain title focus otherwise. Keep focus restoration after rendering so the underlying sheet is no longer inert. Verify with production build and diff checks; user tests mouse Cancel and Escape with empty/whitespace fields and with a populated description.

Dialog width follow-up: widen only the missing-title dialog to 760px, bounded by its backdrop's available width. Use border-box sizing so padding stays inside that limit. Preserve compact centered actions and existing flow. Verify production build and diff checks; desktop/mobile visual testing remains with the user.

Latest layout request: restore both Confirm buttons to 100 × 40px and center them vertically in their suggestion rows. Keep field styling, spacing and all handlers intact. Verify through production build and diff checks; visual acceptance belongs to the user. This supersedes earlier field-height button sizing.

Frontend regression execution is reserved to the user by project instructions; use permitted compilation/static checks for this UI change. No shared interface conflicts: the optional confirmedText input is supplied only by the item panel; other rewrite consumers retain local confirmation tracking.

Verification: production build and production separation check passed after rerunning outside the filesystem sandbox (the first attempt could not traverse ancestor directories). All 19 backend rewrite/API/preview checks passed. Diff whitespace check passed. Existing initial-bundle budget and missing Supabase configuration warnings remain. Self-review confirmed that only replacement/confirmation handlers record baselines; cancellation and error paths leave them alone. Frontend interaction acceptance remains pending with the user.
