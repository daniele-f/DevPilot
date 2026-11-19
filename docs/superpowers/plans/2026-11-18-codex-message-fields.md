# Codex Message Fields Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans in the current chat. Project instructions authorize implementation after design approval.

**Goal:** Give replies, follow-ups and live Codex answers the notes editor's writing and draft features.

**Architecture:** Reuse MarkdownField, RichMarkdownEditor, RewriteText and QuickAccept in one CodexMessageField component. Extend NoteDrafts with optional purpose keys, preserving existing note keys. Keep submission and successful-send cleanup in CodexRunPanel.

**Tech Stack:** Angular 21, TypeScript, existing browser-local draft storage.

**Spec:** DP #10000127's current description and the approved proposal in its notes.

## Global Constraints

- Do not run frontend test suites or open/control browsers. The user owns interaction and visual acceptance testing.
- Preserve Markdown, Ctrl+Enter hints, editable suggestions and submission restrictions.
- Drafts are isolated by user, project, card and input purpose; live answers additionally include run, request and question identity.
- Failed sends retain drafts; successful sends clear only submitted text.

## Review Focus

- Switching cards or users during a send must not clear another draft.
- A run status change must not clear a different reply/follow-up purpose.
- Live request identifiers may repeat in later runs.
- Explicit messages from the notes composer must not clear a separate Codex draft.
- Browser storage failure must retain session text and display the existing warning pattern.

### Task 1: Reuse draft storage safely

**Files:** `src/app/core/note-drafts.ts`, `src/app/core/note-drafts.spec.ts`.

**Interfaces:** Preserve `get(item)` / `set(item, body)`; add optional purpose parameters and `clearOnSuccess(item, body, purpose): () => void`, capturing the original storage identity and clearing only unchanged submitted text.

- [x] Add focused specs for old note-key compatibility, identity/purpose isolation, restoration, storage failure and captured successful-send cleanup.
- [x] Extend the existing service without changing ordinary note storage.
- [x] Type-check specs; leave frontend suite execution to the user.

### Task 2: Share the Codex editor and wire submissions

**Files:** Create `src/app/ui/codex-message-field.ts`; modify `src/app/ui/codex-run-panel.ts`; add focused panel specs.

**Interfaces:** CodexMessageField takes project/context/field identity, label, text, rows, placeholder and disabled state; emits textChange and confirm. CodexRunPanel reads and writes purpose-scoped drafts, preserves suggestions, and invokes captured cleanup only after API success.

- [x] Add panel specs covering failed/successful sends, independent purposes/questions, card switches and explicit notes-composer messages.
- [x] Render the three field types through the shared component; retain existing labels, IDs, limits and submission guards.
- [x] Ensure cleanup uses the original draft identity and does not erase newer text.
- [x] Run production build, TypeScript static checks and diff checks; do not run frontend suites.
- [x] Review the complete diff and hand off concise user testing steps.

## Implementation record

- Existing isolated DevPilot worktree retained. Implementation proceeded directly after design approval.
- Frontend regression specs were added and type-checked, but not executed, as required by project instructions. This overrides the skills' test-execution steps.
- Independent code review found four issues: rich-editor hint visibility, storage warnings hidden by unrelated successful writes, cross-tab cleanup, and editor context across accounts. All were addressed; storage and account cases have regression specs for the user's suite.
- Verification: production build and production-separation check passed; TypeScript spec checking passed; diff whitespace check passed; 18 rewrite backend tests passed.
- Build warnings: initial bundle is 729.54 kB against a 650 kB warning budget. This worktree has no production Supabase configuration, so its production build displays setup instructions.
- Handoff: user checks rewrite preview/replace/cancel, Markdown and Ctrl+Enter in all three field types; refresh/card/account draft isolation; failed-send retention and successful-send cleanup. Frontend acceptance remains pending.
