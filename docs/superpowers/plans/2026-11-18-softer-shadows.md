# Softer Shadows Implementation Plan

**Goal:** Implement the approved DP #10000108 direction: lighter, less expansive shadows across both themes, with the story sidepanel as the reference.
**Architecture:** Keep existing surface borders and use shared theme-aware shadow tokens for floating, compact, drawer and low-elevation surfaces.
**Tech Stack:** Angular and CSS.
**Spec:** Story DP #10000108 description and approved brainstorm supplied in this session.

## Constraints
- Work in the supplied isolated worktree.
- No browser or frontend test suites; user owns visual acceptance.
- Preserve depth and existing layout, behavior and borders.

## Review Focus
- Story sidepanel halo in both themes.
- Menus and dialogs remain distinguishable.
- Directional activity drawer shadow remains subtle.
- Preview notices and popovers follow theme tokens.
- Existing low-elevation card shadows remain restrained.

## Task 1: Apply shared shadow treatment
- [x] Reduce shared floating shadow from 16px/60px to 8px/24px and lower opacity in each theme.
- [x] Add compact, directional drawer, subtle and card shadow tokens in src/styles.css.
- [x] Replace hardcoded shadows in src/styles.css, src/app/ui/activity-drawer.css, src/app/ui/preview-badge.ts and src/app/ui/preview-status.ts with appropriate tokens.
- [x] Review diff, run npm run build and git diff --check.
- [x] Hand off both-theme visual checks to the user.

No automated interaction tests are added for this reversible CSS-only adjustment. Build and static checks verify compilation; visual results remain pending user testing.

Verification: production build and production separation verification passed; git diff --check passed. Build warning: initial bundle 669.94 kB exceeds the 650 kB warning budget. Both-theme visual acceptance remains with the user. Final diff self-review confirmed all box shadows use shared theme tokens and existing surface borders remain.


## Dark-theme follow-up
User reports shadows are no longer visible in dark mode. Increase only dark-theme opacity and add narrow contact shadows for floating surfaces and drawers, retaining the reduced outer blur. Light-theme values remain unchanged. Re-run production build and diff checks; user verifies dark-theme depth.


## Shadow distance follow-up
Increase floating shadow offset from 8px to 12px, compact surfaces from 4px to 6px, and drawer offset from -6px to -12px in both themes. Use the directional drawer shadow for the story sidepanel so its increased distance is visible to the left over the board. Preserve blur and opacity. Verify build and diff; visual distance remains for user review.


## Higher-opacity follow-up
Raise opacity across both themes per user feedback, keeping all offsets and blur radii unchanged. Main floating and drawer shadows use 50% opacity in dark mode and 16% in light mode; compact and low-elevation tokens increase proportionally. Run production build and diff checks, then return visual review to the user.


## Additional dark-mode opacity adjustment
Increase dark-mode floating and drawer shadows to 65% plus 40% contact opacity, compact shadows to 55% plus 30%, subtle shadows to 22%, and card shadows to 12%. Use explicit CSS percentages for clarity. Preserve light mode and all shadow geometry. Verify production build and static diff; user reviews dark-mode visibility.


## Explicit light-mode values
Set light-mode floating and drawer shadows (including the story sidepanel) to exactly 50% main opacity plus 30% contact opacity, retaining the existing tinted shadow color, offsets and blur. Preserve dark-mode and compact/low-elevation tokens. Re-run build and diff checks; user reviews the light-mode result.

