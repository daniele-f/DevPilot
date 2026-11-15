# Account menu and Settings navigation implementation plan

**Goal:** Implement DP #10000023's approved account menu and reversible Settings sidebar transition.

**Architecture:** Keep project content mounted while Settings is open to retain view state. Use the existing Settings component for options, with section navigation owned by the sidebar. Animate persistent sidebar layers and honor reduced motion.

**Constraints:** No browsers or frontend test suites. Existing theme and project AI controls remain intact. Go back supersedes X. Work in the selected worktree; no card writes through MCP.

- [x] Replace profile row with accessible account menu; reuse shortcuts and logout; derive version from package metadata.
- [x] Add animated sidebar Settings navigation and selected section state. Preserve project DOM and scroll positions on entry/exit.
- [x] Simplify Settings component to options; scroll through the full workspace container with reduced-motion support.
- [x] Run production build, TypeScript static check and whitespace check. Review keyboard/focus paths statically.

User review: menu dismissal and keyboard behavior, transition in both directions, reduced motion, narrow/collapsed sidebar, scroll restoration, theme persistence, project and no-project AI states. Frontend test execution is reserved to the user, overriding skill TDD steps.

Verification: production build and production separation verification passed; initial bundle 649.95 kB. TypeScript noEmit and git diff --check passed. Browser checks and frontend suites were not run. Final interaction/visual acceptance remains with the user.

Final review found mobile modal navigation blocking Settings options. Fixed by disabling the backdrop/focus trap during Settings and keeping a compact persistent sidebar beside the scroll area. Final production build, production separation, TypeScript noEmit and whitespace checks passed after the fix.
