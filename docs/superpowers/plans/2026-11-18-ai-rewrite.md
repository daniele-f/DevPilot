# AI rewrite implementation plan

**Goal:** Rewrite card titles, descriptions, acceptance criteria and new/edited notes, with explicit accept/discard previews. This is the scope approved in the story follow-up.

**Architecture:** A project-authorized local API uses a separate, read-only Codex session. A reusable Angular preview control requests text and emits accepted replacements. Existing save flows persist accepted drafts. Codex messages and other fields are excluded.

**Tech stack:** Angular, Node HTTP API, existing Codex App Server RPC.

## Constraints and review focus
- Do not run frontend suites or open browsers.
- Keep original text on discard, errors and stale responses; do not truncate output.
- Enforce existing limits: title 200, description 20000, criterion 500, note 10000.
- Require project ownership, disable agent tools and bound request lifetime/concurrency.
- Reset criterion acceptance when its text changes. Preserve note drafts and normal save behavior.

## Tasks
- [x] Add backend tests for input/output limits, tool restrictions, failure/timeout cleanup and independent requests; observe failures before implementation.
- [x] Implement `TextRewrites.rewrite(userId, projectId, {field,text})` and POST `/api/projects/:id/codex/rewrite`, without workspace writes or run status changes.
- [x] Add optional rewrite capability to the existing Codex client and a reusable inline preview component. Wire only the approved card fields, including new cards and editable notes. Reject stale previews on acceptance.
- [x] Run backend tests, production build and diff checks. Review the change and hand off user testing steps.

## Verification and review
- Nine rewrite-specific backend tests pass, including a real stdio fixture and HTTP access/no-mutation checks. No live model request was made.
- All 114 backend tests pass outside the sandbox; the sandbox prevents preview fixture process cleanup.
- Production build and production separation check pass; initial bundle exceeds the 650 kB warning budget (702.05 kB total).
- Independent code review completed. Kept the existing description Save flow; corrected title cancel state and moved criterion autosave to focus leaving the whole criterion editor so it cannot swallow rewrite clicks.
- User testing remains: generate/accept/discard each approved field, edit while a suggestion is pending, save and reopen, check criterion acceptance resets, and verify keyboard/mobile layout. Frontend suites and browsers were not run.
