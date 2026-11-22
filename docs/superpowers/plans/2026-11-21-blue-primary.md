# Primary Color Implementation Plan

**Goal:** Apply the user's latest request: blue #2563eb as the primary color in light mode only.

**Architecture:** Keep the light-mode accent #2563eb with white primary button text. Restore the original dark-mode #b2ec8c accent and #182413 text. Existing token consumers inherit their theme's palette.

**Tech Stack:** Angular and CSS custom properties.

**Spec:** User-approved proposal on story #10000156.

## Constraints

Preserve semantic status colors. No browsers or frontend test suites; visual acceptance belongs to the user.

## Task: Update and verify the palette

- [x] Restore the original dark-mode accent and text tokens in `src/styles.css` for this revision; retain blue in light mode.
- [x] Calculate primary text contrast in both themes; require at least 4.5:1. Dark: 11.74:1; light: 5.17:1.
- [x] Run `npm.cmd run build` and `git diff --check`; inspect the diff for unchanged semantic colors. Passed; existing initial bundle budget warning remains.
- [ ] Hand off both themes for user visual testing.
