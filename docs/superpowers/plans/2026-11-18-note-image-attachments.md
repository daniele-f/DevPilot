# Note Image Attachments Implementation Plan

> Implement inline in the current managed worktree using the executing-plans skill. Design approval authorizes implementation under AGENTS.md.

**Goal:** Upload and paste removable image attachments in the local new-note composer.

**Architecture:** A focused Angular attachment component reads and previews files. The item panel submits its payload through an optional repository capability to the existing local note endpoint. The backend stores images with the note and appends their Markdown below the text.

**Tech stack:** Angular, TypeScript, local Node API and SQLite.

**Spec:** ../specs/2026-11-18-note-image-attachments-design.md

## Constraints and review focus

- No browsers or frontend test suites. Run backend tests and production build.
- Keep existing text-only notes compatible; support empty text only with images.
- Reject invalid type, size and count before reading files and at the API boundary.
- Guard asynchronous reads against story changes; preserve attachments on failed submission.
- Prevent simultaneous submission/read and make previews keyboard removable.
- Keep the existing hosted text-only repository behavior; expose attachment controls only with backend support.

## Tasks

- [x] Add a backend regression test for image-only notes; observe failure. Add API cases for count/size/type limits and length overflow with no partial writes.
- [x] Permit image-only notes in `dev-server/workspace.mjs`, retaining combined Markdown length validation and transactional attachment writes. Run `node --test dev-server/note-images.test.mjs`.
- [x] Add `NoteImageUpload` and an optional `addNoteWithImages` repository capability, implemented by `LocalRepository`.
- [x] Create `src/app/ui/note-attachments.ts` with file upload, clipboard paste, previews, removal, errors, read-in-progress state and context-safe cleanup. Wire it into the new-note form in `item-panel.ts` and allow image-only submission. Preserve failed drafts; clear attachments only on success.
- [x] Keep rich-editor file pastes out of its plain-text paste path so the composer can handle them. Do not change other rich editors' image behavior.
- [x] Run local backend suite and production build. Review the diff for race conditions, disabled states and draft handling. Hand off frontend upload, paste, removal, reload and failure testing to the user.

## Verification and review

- Image-only API test first failed with HTTP 400; it passes with the implementation. The note API uses HTTP 200 for successful creation.
- `node --test --test-timeout=60000 dev-server/*.test.mjs`: 134 passed, 0 failed. The initial sandbox run stalled in child-process preview cleanup; the escalated run completed.
- `npm.cmd run build`: passed, including production separation verification. Warnings: missing hosted configuration and initial bundle 729.37 kB versus the 650 kB warning budget.
- `npm.cmd exec -- tsc --noEmit -p tsconfig.app.json`: passed, covering the local adapter.
- `git diff --check`: passed.
- Independent static review found global file-paste interception could discard mixed clipboard text in other editors. Fixed by an explicit opt-in input bound only on the attachment-enabled composer; final build and TypeScript checks passed after this change.
- Frontend suites and browser checks were not run. Upload, native paste, clipboard-button fallback, previews/removal, timeline sort, failed-post retention and saved-note reload remain user checks.
