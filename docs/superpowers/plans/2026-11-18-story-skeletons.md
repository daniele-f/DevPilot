# Story Loading Skeletons Implementation Plan

**Goal:** Show card-shaped loading placeholders in Board and row-shaped placeholders in List/Archive.

**Architecture:** Keep the existing `store.loading()` branch and request lifecycle. Render presentation-only placeholders using existing board/list layout classes and theme tokens. No repository or backend changes.

**Tech Stack:** Angular templates and CSS.

**Spec:** User-approved proposal on DP #10000063: three cards per expanded lane, skeleton rows in List/Archive, accessible announcement, reduced motion, existing result/empty/error handling.

## Constraints

- Work in the selected worktree and proceed inline after design approval.
- Do not open browsers or run frontend test suites; the user owns interaction and visual testing.
- Use builds and static checks for implementation verification.

## Implementation

- [x] Replace the loading spinner in `src/app/app.html` with board placeholders respecting `boardColumns()` and `laneCollapsed()`, or six list placeholders depending on the active view.
- [x] Style placeholders in `src/styles.css` using existing theme tokens, layout classes, and a reduced-motion override. Keep decorative content hidden from assistive technology and announce loading once.
- [x] Run `npm.cmd run build` and `git diff --check`; review loading/result branches and responsive list classes. Do not run frontend tests.

## Verification record

Production build and production separation check passed. The sandbox prevented Angular path resolution; the permitted retry outside the sandbox succeeded. Build warnings: Supabase is unconfigured in this worktree, and the initial bundle exceeds the 650 kB warning budget. No frontend test suites or browsers were run. Static review confirmed that loading uses the existing result branch, decorative placeholders contain no controls, collapsed lanes omit cards, and list placeholders retain responsive layout classes. The loading announcement sits outside the busy region so it is not deferred by that region.

## User verification

Check delayed requests in Board, List and Archive, collapsed lanes, success/empty/error transitions, light/dark themes, narrow screens, and reduced motion. Frontend results remain pending user testing.
