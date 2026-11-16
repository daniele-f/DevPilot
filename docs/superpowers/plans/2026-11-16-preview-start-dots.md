# Preview startup dots implementation plan

**Goal:** Implement the approved DP #10000080 description and brainstorm decisions.

**Architecture:** Keep request-pending state in CodexRunPanel and combine it with the server's starting status. Render three decorative animated dots beside an accessible status label. Preserve existing success and failure handling.

**Tech stack:** Angular signals, component template and CSS.

## Task 1
- [x] Update `src/app/ui/codex-run-panel.ts` to track the pending start request, reset on card changes, and reject duplicate starts while pending or starting.
- [x] Show Starting preview immediately and throughout server startup; retain Open preview and error/retry transitions.
- [x] Add staggered dot animation with an explicit duration override for the global reduced-motion rule, as approved.
- [x] Run production build and review diff. Frontend tests and browser verification are reserved for the user.

## User verification
Check immediate feedback during a slow request, repeated clicks, startup success, startup failure/retry, reduced-motion animation, and switching cards during startup.

Verification: npm.cmd run build passed, including Angular compilation and production-separation verification. Bundle budget warning: 662.60 kB versus 650 kB. git diff --check passed. Self-review covered pending request cleanup, card changes, duplicate guards, and reduced-motion CSS specificity. Frontend interaction tests remain for the user.

