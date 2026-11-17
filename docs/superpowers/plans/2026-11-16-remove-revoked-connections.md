# Permanently remove revoked connections

**Goal:** Implement DP #10000060's approved permanent revocation, cleanup, token rejection, and empty-list copy.

**Architecture:** Keep the existing SQLite schema and foreign-key cascades. Delete connection rows on explicit revocation and OAuth refresh replay; add a numbered startup migration to delete historical revoked rows. Preserve active rows and permissions.

**Constraints:** No browser use or frontend test suites. The user verifies frontend interaction and appearance. Work in the supplied story worktree; no card writes through MCP.

## Implementation

- [x] Add backend regression tests for permanent deletion, token rejection, authorization boundaries, OAuth cascading, and migration cleanup preserving active rows. Run to observe failures.
- [x] Replace soft deletion in Connections and OAuth replay; add migration 031. Update OAuth regression expectations for absent revoked grants.
- [x] Set empty-list copy to "No active connections" and remove obsolete revoked-row rendering.
- [x] Run focused backend tests, full local backend suite, and production build. Review the diff and hand off user UI checks.

## Review focus

Check project ownership and connection scoping before deletion, OAuth refresh replay invalidation, cascade behavior for consumed refresh records, migration preservation of active permissions, and UI reload after revocation.


Verification: focused backend tests 7/7; complete backend suite 100/100; production build passed (initial bundle warning: 663.18 kB / 650 kB). Initial sandbox build hit directory permissions; backend suite stalled in preview child tests. Both succeeded outside the sandbox. Frontend testing remains with the user.
