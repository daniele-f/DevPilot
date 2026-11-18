# Missing story title implementation plan

**Goal:** Replace missing-title errors with a dialog that can suggest an AI title from the description.

**Architecture:** Use the existing Codex rewrite service to preview both fields. Each field's Confirm button applies only that field and keeps the dialog open. A separate Create Story action becomes available after title confirmation. Description confirmation is optional. Existing-story title edits retain explicit saving after Continue closes the dialog.

**Constraints:** No browsers or frontend test suites. No new AI provider or credentials. Reuse existing dialog styling, focus trapping and cancellation API. Work in the supplied isolated worktree.

- [x] Add a dialog with generation, preview, use-title and manual-entry actions. Handle empty descriptions, unavailable AI, failed requests, cancellation and component destruction.
- [x] Intercept blank and whitespace-only titles in story creation and title editing. Keep underlying sheet inert while the dialog is open; restore title focus when it closes.
- [x] Run the production build, existing backend rewrite tests and diff checks. Leave all interaction criteria for user testing.

**Review focus:** Use title resumes the existing validated creation path exactly once for a new story; description replacement is opt-in and does not invalidate the title; external description changes do invalidate suggestions; no late result after cancellation; empty-description guidance; title length validation; no nested active focus traps.

**Description rewrite follow-up plan:** Keep the existing API response's `text` alongside its title, show a scrollable preview, and emit a separate description replacement event to the item panel. Track the expected self-applied description update so it does not clear the title suggestion; continue invalidating suggestions for external changes. Verify the production build, backend rewrite checks and diff checks without frontend suites.

**Dialog layout follow-up plan:** Place each suggestion and its corresponding action side by side in a two-column grid. Move generation/retry into the body and leave only Cancel in the footer. Keep existing handlers and verify the build and diff checks; layout acceptance remains with the user.

**Visual polish follow-up plan:** Add three staggered animated dots during generation with a reduced-motion override. Give both suggestion previews shared typography, borders, padding and scrolling, both actions the same primary style and dimensions, and separate the sections by 28px. Verify compilation and diff checks; leave visual and interaction acceptance unchecked for user testing.

**Button size correction:** Replace the wrapping description-action label with “Replace” (“Replaced” after use), retaining the full accessible label and tooltip. Set both action columns to 100px and both buttons to 40px high with identical padding, typography and single-line labels. Verify the production build and diff checks; the user verifies the resulting appearance.

**Latest approved flow (supersedes earlier action and footer decisions):** Rename both field actions to Confirm and stretch each to its adjacent preview's height. Track title confirmation separately, emit the title to the draft without closing, and keep self-applied description changes from resetting confirmation. Add Create Story to the right of Cancel, disabled until title confirmation; only this footer action invokes the existing creation path. For existing stories, label the footer action Continue and retain explicit title saving. Verify compilation, backend rewrite checks and diff checks without frontend suites or browsers.

**Follow-up plan (user feedback):** After applying the generated title and closing the dialog, call the existing `save()` path only for a new, nonremoved story. This preserves validation and all draft fields. Verify with the production build and diff checks; the user tests story creation.

**Verification:** Existing backend rewrite and trusted preview tests: 16 passed. Production build and production separation check passed; build reports the 650 kB initial-bundle warning and missing production Supabase configuration. No frontend suites or browsers used. Frontend acceptance remains pending.
