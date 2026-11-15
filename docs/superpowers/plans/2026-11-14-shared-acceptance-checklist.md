# Shared Acceptance Checklist Implementation Plan

Approved scope: retain the checklist as shared observable verification criteria. Codex maintains criteria once scope is clear, checks only verified results with evidence, and leaves frontend testing and final acceptance to the user.

- Add a validated checklist protocol for implementation progress and final output. Keep storage compatible with the existing text/completed model; record verification evidence in Codex notes.
- Preserve existing relevant criteria by instruction and reject stale updates if the user changed the checklist during a run. Never change status from checklist completion.
- Cover validation, evidence, progress/final persistence, user-edit conflicts, and Brainstorm isolation with backend tests.
- Clarify checklist help text. Run backend tests, production build, and diff checks; leave frontend testing to the user.
