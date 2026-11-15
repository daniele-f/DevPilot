# Floating preview Codex status

Approved spec: DP #10000064 description and approved brainstorm supplied with the task.

Reuse the existing Angular story pill and global CSS. Keep preview content isolated in its snapshot; expose only the source card's latest run status through an authenticated endpoint reading the live workspace database already used for preview sessions. Poll every two seconds, with cleanup and no overlapping requests. Mount the floating component outside the app shell so scroll containers cannot clip it. Use the browser top layer to keep it over dialogs as well as ordinary content.

- [x] Add backend regression coverage for authentication, live database changes, source isolation, and main-workspace absence; observe failure.
- [x] Implement the read-only status endpoint without constructing a live CodexRuns instance (which would interrupt active runs).
- [x] Extract the story pill to a shared component and add the fixed preview pill with alternating hover position.
- [x] Run backend regression tests, Angular build/static checks, and inspect the diff. Leave visual and interaction acceptance for the user.

Verification: six backend tests passed. Production build and separation guard passed. TypeScript and diff checks passed. The initial build revealed a direct local API import in the shared component; replaced it with a local-only injected provider. Frontend suites and browser checks were not run, per project instructions.
