# Rewrite Highlights Implementation Plan

**Goal:** Highlight added and replaced words in AI suggestions, keeping unchanged words plain and deletions hidden.
**Architecture:** A shared Angular component renders escaped text segments from a word-level longest-common-subsequence comparison. Compare against the draft captured when generation starts. Acceptance continues to emit the untouched suggestion string.
**Tech Stack:** Angular, TypeScript; no new dependencies.
**Spec:** User-approved proposal on DP #10000128, 2026-11-18.

## Constraints

- Cover field rewrites and the missing-title dialog's rewritten description.
- Generated titles without an original are highlighted in full, including spaces (user feedback, 2026-11-19).
- Preserve whitespace and punctuation; support both themes.
- No browsers or frontend test execution. Use production build and static checks; user tests interactions.

## Steps

- [x] Add word-diff helper and shared renderer, with regression specs for replacements, insertions, deletions, repeated words, Unicode, whitespace and literal markup.
- [x] Integrate field preview using its captured original; snapshot the missing-title description before generation so confirming does not remove highlights.
- [x] Run production build and diff checks. Review acceptance paths and provide user testing steps.

## Review focus

Repeated words must align in sequence; whitespace must reconstruct exactly; markup must remain literal; accepting must not emit highlight markup; long input must not allocate a quadratic matrix. Frontend specs are supplied for the user to run under the project testing policy.

## Verification

Production build and production separation verification passed. Initial bundle warning: 729.53 kB against a 650 kB warning budget. `npx.cmd --no-install tsc -p tsconfig.spec.json --noEmit` and `git diff --check` passed. Independent static review reported no actionable findings. Frontend specs, interaction checks, and theme checks remain for the user; no browser was used.

## Follow-up: full generated title highlighting

Plan: add an explicit full-text mode to the shared renderer and enable it for both generated-title previews. Keep field rewrites using word comparisons and acceptance emitting plain text. Verify with a production build and static diff checks; user verifies the visible result.
