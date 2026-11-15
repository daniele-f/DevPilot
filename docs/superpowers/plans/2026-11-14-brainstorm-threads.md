# Brainstorm threads implementation plan

Approved scope: DP #10000032 story notes, approved by the user before implementation.

- [x] Persist linked brainstorm threads and messages separately from notes. Reuse the existing Codex runner and permissions.
- [x] Route Brainstorm exchanges to the open thread, include its transcript in model context, and isolate new conversations after closure.
- [x] Add an explicit finish action that requests a Codex summary, writes it to notes, closes the thread only on success, and leaves the card in Brainstorm.
- [x] Render note links and a readable thread log with existing reply controls. Closed logs remain accessible.
- [x] Verify backend lifecycle, ownership, restart persistence, failure behavior and duplicate finish protection; run backend tests and production build. Frontend testing belongs to the user.

Validation: 55 backend checks passed. Production build and production separation verification passed; the build reports an initial bundle budget warning (675.78 kB versus 650 kB). No browser or frontend test suite was run.

Implementation choice: reuse the current workspace because it contains ongoing changes that this story builds on. Preserve the explicit implementation action; switching to implementation does not silently close an unfinished brainstorm.
