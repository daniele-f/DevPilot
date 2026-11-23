# Card rewrite options implementation plan

> Execute inline with superpowers:executing-plans; design and implementation are approved.

**Goal:** Add independent append-only and approval settings for automatic Codex card rewrites.

**Architecture:** Persist project options and one versioned pending proposal per card in SQLite. Enforce restrictions on the server, expose review endpoints, and show proposals in the existing card Codex panel. Manual rewrite endpoints remain separate.

**Tech stack:** Angular, Node, SQLite.

**Spec:** Story #10000157 approved brainstorm: options default off; append means exact prefix preservation with unchanged title/type; approval shows before/after and Approve/Reject; concurrent text edits invalidate proposals.

## Constraints and review focus

- No browsers or frontend suites. Use backend tests and production build.
- Preserve existing project choices and retain sub-options when automatic rewriting is disabled.
- Prevent stale approvals, proposal replacement races, unauthorized access, and applying proposals to archived/done cards.
- Recheck current settings on approval, so a newly enabled append restriction cannot be bypassed.
- Keep manual field AI behavior unchanged.

## Tasks

- [x] Add backend regression cases in `dev-server/card-description.test.mjs` for defaults, append preservation, pending/approve/reject, replacement IDs, concurrent edits and current settings; run to confirm failure.
- [x] Add migration `035_card_rewrite_options.sql`, extend `CodexRuns.textSettings`, enforce policy in `applyCardUpdate`, and implement `cardRewrite(userId, itemId, value?)` for GET/approve/reject with version checks and Codex history. Add routes in `server.mjs`. Run backend cases.
- [x] Extend `src/app/core/codex-runs.ts` contracts and API methods. Add native labeled settings checkboxes and card review controls with readable before/after, stale state, loading/error handling, and refresh after approval. Reuse the existing `codex-run-panel.ts` polling and mutation handling.
- [x] Run backend suite and production build, review diff, record results and concise user testing steps. Leave visual and interaction criteria pending.

## Execution notes

- Initial regression run: three new tests failed as expected; implementation made them pass.
- Added a whitespace regression that failed before preserving the raw description in append-only mode; now passes.
- Verification: full backend suite 162/162; follow-up focused card tests 16/16 and settings/review API tests 2/2; production build passed (initial bundle budget warning); `git diff --check` and Node syntax checks passed.
- Used the existing card panel rather than introducing another component so proposal loading shares its request epochs, polling, and mutation locks.
- No frontend suite or browser was run. Work remains in the managed story worktree for user review.
- Independent read-only review found one compatibility regression: an older backend lacks the proposal route and could block the card panel. Fixed by tolerating optional-route 404 responses and displaying a restart notice, matching the existing permissions fallback. Frontend runtime verification remains with the user.
