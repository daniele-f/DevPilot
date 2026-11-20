# Card Image Fields Implementation Plan

**Goal:** Extend approved image attachments to description, checklist, note editing and all Codex message fields; exclude title.

**Spec:** ../specs/2026-11-18-note-image-attachments-design.md

**Architecture:** Reuse the existing preview/file-reading component inside a field wrapper. Store field uploads independently of notes, insert stable Markdown references into existing drafts, and guard save/send against unresolved uploads. Existing new-note posting remains transactional. Backend and Codex-context work can proceed independently of frontend integration against the agreed upload API.

**Constraints:** No browsers or frontend test suites. Preserve three-image and 5 MB PNG/JPEG/WebP limits, current field character limits, draft failures and title behavior. Keep hosted repositories text-only until an upload capability exists.

- [x] Write backend tests first and add project/card-owned storage, scoped upload API and GET/HEAD access. Claim new-card draft assets on first save; cascade deletion with owner.
- [x] Write Codex context tests first and safely materialize authorized image references into local run files, enriching outgoing context/replies without rewriting stored text.
- [x] Add optional repository capability and shared upload activity tracking.
- [x] Add reusable attachment field wrapper with upload/paste/drop, current-body previews, metadata, removal, length validation, retries and context-safe completion.
- [x] Integrate description, checklist, note-edit and all Codex message fields; leave title unchanged. Support image-bearing messages from the notes composer without posting an extra note.
- [x] Preserve discard protection and coordinate document drag recognition across multiple enabled editors. Independent static review identified these two integration issues; both were fixed.
- [x] Complete final production build, TypeScript and whitespace checks. Backend suite: 143 passed, zero failures.

Final checks passed after the reviewed frontend fixes: production build with separation verification, `tsc --noEmit -p tsconfig.app.json`, and `git diff --check`. Build warnings: unset hosted configuration and initial bundle 732.11 kB versus the 650 kB warning budget. No browser or frontend suites were run.

User checks: upload/paste/drop in each field, three previews on one row, opaque remove button, preview size below name, saved size after name, compact small-image link cue, reload persistence, failed upload/retry/removal, discard confirmation, and Codex image inspection. Field limits include Markdown references; checklist text remains limited to 500 characters. No frontend suites or browser checks are run by Codex.

## Dragged text follow-up

Root cause: the shared drop handler rejected `text/html` even when `text/plain` was available; ordinary browser text drags include both. StarterKit's block drop cursor added another insertion line alongside the browser caret.

- [x] Accept external Markdown/plain text at the drop coordinates, ignoring its HTML representation, and keep code-block/inline-code drops literal.
- [x] Preserve ProseMirror's internal selection-move handling to avoid duplicating selected text.
- [x] Disable the extra drop-cursor plugin. Preserve normal gap-cursor navigation but hide its line and the native text caret while hovering image files over an attachment area.
- [x] Verify TypeScript, production build and whitespace checks. Leave text/image drag interaction checks to the user.

Drag follow-up checks passed: TypeScript and production build/separation verification. Existing warnings remain for missing hosted configuration and initial bundle size (732.24 kB versus 650 kB). Backend code was unchanged; its prior 143 passing tests were not rerun. No frontend suites or browser checks were run.
