# Card References Implementation Plan

**Goal:** Implement DP #10000027's approved brainstorm: matching references everywhere, board-card previews on hover/focus, navigation on activation, unmatched numbers as text, and unchanged editing/URLs/code.

**Architecture:** A shared reference index and tokenizer serve plain text, saved Markdown, and nonpersistent Tiptap decorations. A delegated interaction controller opens one viewport-clamped native popover and routes navigation through the existing panel guard. Board and preview share card content. The native popover keeps previews above the existing preview-checklist popover.

**Tech stack:** Angular signals, CDK overlay, Tiptap/ProseMirror.

**Constraints:** No browser control or frontend test execution. Use the existing isolated worktree. Keep story fields unchanged; integration owns progress and handoff.

## Tasks

- [x] Add reference tokenizer and frontend regression specs for matched/unmatched references, URLs, code, and original text preservation. Leave frontend execution to the user.
- [x] Add shared reference index, text component, Markdown link rendering, delegated pointer/keyboard activation, and viewport-aware preview. Reuse board card content in the preview.
- [x] Integrate titles, descriptions, notes, activity, checklists, and rich-editor decorations. Keep decorations out of serialized Markdown. Preserve existing unsaved-change guards and avoid nested button/link controls.
- [x] Run Angular production build and TypeScript static checks; inspect the diff against the approved scope. Hand off hover/focus/click, editing, unmatched references, URLs, and code checks to the user.

## Verification and handoff

`npm.cmd run build` passed, including production separation verification; initial bundle 749.68 kB exceeds the 650 kB warning threshold. `npx.cmd tsc --noEmit -p tsconfig.app.json`, `npx.cmd tsc --noEmit -p tsconfig.spec.json`, and `git diff --check` passed. Frontend specs were added and type-checked, not executed per project preferences. Static review findings about rewrite token boundaries and top-layer checklist previews were addressed and re-reviewed.

User checks: add an existing reference and an unmatched number in each text location; hover and Tab-focus the existing reference; activate it from inside another card; confirm both Keep editing and Discard changes paths; edit/save/reopen references, existing URLs and code; check archived/cross-project targets and the preview acceptance checklist.

## Review focus

Reference changes after refresh/deletion, archived and accessible project cards, huge or adjacent numbers, links inside card openers, editor serialization and typing, tooltip Escape/scroll/viewport handling, and markup escaping.
