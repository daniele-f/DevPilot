# Side-panel stack Implementation Plan

**Goal:** Reveal the previous side panel to the left and move navigation controls with the stack.

**Architecture:** Extend the existing inert snapshot history and shared 240ms transition. Keep the live panel at 570px; expand only the visible parent by 24px, capped at viewport width. Derive control offset from existing back history, without changing draft or navigation ownership.

**Tech Stack:** Angular, CSS, Web Animations API.

**Spec:** Approved #10000027 brainstorm proposal of 2026-11-20, including the controls follow-up.

## Constraints and review focus
- No browser interaction or frontend suites. Run build and app/spec TypeScript checks.
- Preserve fullscreen sizing, mode synchronization, unsaved-change guards, and inert history cleanup.
- Repeated visits use a constant 24px offset, never depth multiplication.
- Reduced motion skips panel and control animation.
- Narrow viewports cap parent width and retain the existing mobile control layout.

## Implementation
- [x] Add side-parent styling to retained snapshots and expose the active parent in side-panel mode.
- [x] Use existing geometry animation to expand forward parents and shrink returning cards.
- [x] Bind stack state on the live panel; shift desktop controls 24px and coordinate their motion, hiding inert duplicate controls.
- [x] Add specs covering repeated side visits, returns, mode changes and reduced motion; type-check only.
- [x] Run production build, application/spec TypeScript and whitespace checks; review diff and hand off visual testing.


Verification: application/spec TypeScript checks and production build passed; whitespace checks passed. Existing initial bundle warning: 770.25 kB against 650 kB. Frontend suites and browser verification were not run. Visual acceptance remains with the user.
