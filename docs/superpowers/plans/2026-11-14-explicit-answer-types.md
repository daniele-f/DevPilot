# Explicit Answer Types Plan

- [x] Add backend regressions for all explicit types, malformed combinations and legacy yes/no labels without a type.
- [x] Extend output schema, guidance and normalization; reuse JSON persistence without database migration.
- [x] Render explicit types and remove wording/label heuristics.
- [x] Run backend suite and build; hand off in Ready for Review.

Verification: all 48 backend tests and production build passed. Initial bundle warning remains (14.50 kB over budget). Scoped code review found no material issues. Frontend suites and browsers were not run.
