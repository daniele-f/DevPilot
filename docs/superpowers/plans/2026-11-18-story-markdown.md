# Story Markdown Implementation Plan

The subsequent user-approved direct formatted editing scope is implemented by [the formatted Markdown plan](2026-11-18-formatted-markdown.md). This document records the earlier source/preview implementation.

**Goal:** Markdown source editing and preview for descriptions, notes, and acceptance criteria; plain-text titles.

**Architecture:** Project existing editors into a reusable Write/Preview wrapper. Keep projected editors mounted so forms, drafts, keyboard actions, and textarea references retain their behavior. Render previews using NoteContent and its existing sanitized Markdown renderer.

**Tech stack:** Angular signals, content projection, existing marked renderer.

**Scope:** User confirmed descriptions, notes, and acceptance criteria. Source editing with preview is the implementation choice; no rich-text editor or schema changes. Subsequent user feedback requests removal of the Markdown syntax hints.

## Constraints

- Work in the existing DevPilot isolated worktree.
- No browser operation or frontend test suites; the user owns interaction and visual testing.
- Keep existing field limits, saving, draft recovery, checklist controls, and Ctrl+Enter behavior.

## Steps

- [x] Add `src/app/ui/markdown-field.ts`: named Write/Preview buttons, projected source editor, and NoteContent preview with empty state. Remove syntax hints per user feedback.
- [x] Wrap description, criterion, new-note, and edited-note editors in `src/app/ui/item-panel.ts`. Keep description collapse controls inside the source view, saving outside it, and titles untouched.
- [x] Run production build, TypeScript static check, and diff whitespace check. Review for form registration, unsafe HTML, accidental submits, lost drafts, and narrow-layout overflow.
- [x] Hand off user checks for formatting, toggling without losing edits, saving/reopening, checklist toggles, and keyboard shortcuts.

## Verification record

Frontend TDD is deferred under project instructions prohibiting frontend test suites. Production compilation and static review verify integration; user testing verifies interaction and visual behavior.

`npm.cmd run build` passed, including the production separation check. The first sandboxed attempt failed on directory access; the approved retry succeeded. Build warnings: initial bundle 725.88 kB exceeds the 650 kB warning budget; Supabase is not configured in this worktree. `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json` and `git diff --check` passed.

Independent code review found no concrete issues. User interaction and visual checks remain pending, including Write/Preview switching, save/reopen, empty previews, narrow layouts, draft recovery, checklist toggles, and Ctrl+Enter.

Follow-up sizing fix: the notes form uses `align-items: flex-end`, and the new Markdown wrapper lacked the `width: 100%` rule previously supplied by its direct rewrite-editor child. Give the wrapper full width to prevent shrink-to-fit sizing for new and edited notes. User should confirm width in side-panel and fullscreen modes.
