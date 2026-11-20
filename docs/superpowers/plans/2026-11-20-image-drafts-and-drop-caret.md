# Image Draft Persistence and Text Drop Follow-up

**Approved scope:** Keep a visible vertical caret during text drags, preserve dropped text's exact whitespace without extra paragraph breaks, and restore draft images after refresh. Existing accepted attachment behavior remains in place.

**Constraints:** No browsers or frontend suites. Current field limits, upload validation, account isolation and final acceptance remain unchanged. Preserve user-checked criteria except revised text-drop behavior; add a pending refresh-draft criterion.

- [x] Inspect the current shared editor and field save/draft paths. Markdown insertion caused paragraph breaks; pending files were memory-only.
- [x] Render a vertical text-only drop caret using ProseMirror coordinates, cleaned up on leave/drop/end, editor replacement and destruction. Insert external/copied text as inline text/hard breaks rather than Markdown blocks; keep internal moves and image handling.
- [x] Add private IndexedDB image drafts with account/project/card/field keys and ordered/coalesced writes, restoring validated snapshots and handling unavailable storage.
- [x] Store new-note pending files and shared-field pending files/body references; restore with context guards and protect newer content via an explicit restore/discard choice.
- [x] Persist selection/removal before displaying the preview change; clear snapshots on successful save/send and new-card creation.
- [x] Preserve unsaved checklist row structure alongside per-field images; renumber draft keys on row deletion, protect pending restore decisions, and clear explicit discards. Static review identified and corrected these lifecycle cases, including retrying checklist metadata after storage failures.
- [x] Complete static review, TypeScript and production build. No backend code changed; prior backend evidence remains valid.

Checks: production build/separation verification, TypeScript and whitespace checks passed. Static review covered draft restore, checklist row creation/deletion, explicit discard and submission cleanup; identified issues were fixed. Drafts use IndexedDB so image files do not consume the small localStorage text quota. Reopening note editing restores its private draft after refresh. Existing build warnings remain for unset hosted configuration and the initial bundle warning budget. Frontend tests/browser checks were not run; new caret and refresh behavior await user testing.

User retest: drag external single-line text into the middle of a paragraph and confirm the vertical caret and no added breaks. Repeat with leading/trailing newlines intentionally selected, code blocks and internal moves. Add images without posting/saving, refresh, and verify note drafts, description/checklist drafts, reopened note edits and Codex replies retain images. Test retry/removal after refresh and verify successful posts/sends and removals do not restore old images.
