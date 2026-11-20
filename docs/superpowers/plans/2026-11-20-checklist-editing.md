# Checklist Editing Implementation Plan

**Goal:** Implement the user-approved read-only checklist with Edit, Cancel and Save.

**Architecture:** Keep checklist changes in the existing card draft. A local edit-mode signal gates all checklist mutations; only explicit Save persists them. Cancel restores the latest saved checklist. Reuse the existing Markdown renderer and persistence/error handling.

**Constraints:** Work in the supplied isolated worktree. No browsers or frontend test suites. Card updates are handled by the integration.

**Latest approved refinement:** Read-only applies to criterion text. Checkbox toggles save immediately outside edit mode and are disabled during editing. Update toggle guards and retry routing accordingly. Style each row with the preview panel's `1px solid var(--border)` and `var(--panel)` background. Verify with the production build, diff check and code review; interaction checks remain with the user.

**Review refinement:** Move the checklist action row below the list and Add criterion. Use the existing compact secondary button styles for a subtle bordered Edit button. Preserve the edit, cancel and save handlers; validate with the production build and diff check.

- [x] Update `src/app/ui/item-panel.ts` to show read-only Markdown and disabled checks initially, replacing Edit with Cancel/Save during editing.
- [x] Remove checklist autosaves; preserve check authorship, add/remove, close-with-unsaved-changes protection and save errors. Cancel restores the latest saved criteria without affecting other fields.
- [x] Run the production build and `git diff --check`; review save, cancel, empty checklist, incoming updates and failed-save paths. Leave interaction checks to the user.

Verification: `npm.cmd run build` passed outside the sandbox (the sandbox prevented Angular from resolving files). Production separation verification passed. Build warnings: Supabase is unconfigured in this worktree, and the initial bundle exceeds its warning budget. `git diff --check` passed. No frontend suite or browser checks ran.
