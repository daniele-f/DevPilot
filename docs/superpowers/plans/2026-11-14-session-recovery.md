# Session Recovery Implementation Plan

- [x] Write backend regression with a seeded locked conversation; verify no recovery happens on reads and recovery explicitly bypasses resume.
- [x] Add recovery-status migration and validated recover_session action; carry notes and confirm success only after turn acknowledgement.
- [x] Add conditional recovery UI, progress/result feedback and error detail.
- [x] Run backend suite and build, review, hand off. Do not recover the real failed story.

All 49 backend tests and production build passed. Initial bundle warning remains (15.65 kB over). Scoped review found no material issues. Only fixture sessions were recovered; the real failed run was left untouched.
