# Preview Startup Implementation Plan

**Goal:** Reduce avoidable preview startup work for DP #10000072.

**Architecture:** Keep dependencies and Angular caches private to each worktree. Override CI only for the DevPilot frontend child so Angular can reuse its default local cache; retain CI for installation and generic preview scripts. Prefer npm's download cache without preventing network fallback.

**Constraints:** No browsers or frontend test suites. Verify launcher behavior with backend fixtures and use noninteractive builds for timing. User performs frontend acceptance.

- [x] Add a backend launcher regression that starts under CI and observes the frontend child environment. Confirm it fails before the fix.
- [x] Set the DevPilot frontend child's CI to false and disable Angular analytics prompts explicitly.
- [x] Test and add npm's prefer-offline installation flag, retaining signature checks and private dependencies.
- [x] Run preview backend tests, static syntax checks, and compare repeated development build timings with and without CI.
- [x] Review the diff and report evidence plus user testing steps.

## Verification

Both new regression assertions failed before implementation and passed afterward. All 94 tests passed with `node --test dev-server/*.test.mjs`. The nine preview-focused tests also passed separately. Syntax checks and `git diff --check` passed.

Independent code review found no blocking issues and confirmed the installed Angular implementation recognizes the child environment overrides. The reviewer also passed all three focused dependency and launcher tests.

Sequential development builds of this worktree measured 13.262 seconds with the previous CI environment, 12.324 seconds with an initially cold local cache, and 8.485 seconds with a warm cache (about 36% less than the previous environment). These are indicative local compilation timings, not full preview startup timings. Private dependency installation is still necessary on a new card; a cached npm install here took 23 seconds. No browser or frontend test suites were run.

User check: start a card preview, verify it opens and reflects that card's changes, stop it, and restart the same preview to compare startup speed. Check another card independently to confirm isolation.
