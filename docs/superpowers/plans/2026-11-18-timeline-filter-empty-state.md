# Timeline filter empty state

Approved scope: show the exact filter guidance whenever the loaded timeline has no matching entries, always above the available note input in either sort order. Preserve the existing filter preferences, label handling, ordering and scroll-lock release.

1. In `src/app/ui/item-panel.ts`, move the empty-state block into the shared `noteComposer` template immediately before its form. Remove the alternate no-notes copy so all empty filter results use the approved wording. Keep the existing loading/error guard.
2. Preserve the existing local changes in `item-panel.ts` and `timeline-filter.ts` for label clicks and scroll lock.
3. Run `git diff --check` and `npm.cmd run build`. Frontend suites and browser checks are owned by the user and will not run here.
4. Hand off for testing: both timeline orders, all filter combinations, persistence, label clicks, keyboard dismissal and scroll lock.

Pre-flight: one template change; no shared interface changes.

Order-scroll follow-up: route the order button through an item-panel handler that captures scrollTop, releases edge following, toggles the saved order, then restores scrollTop in the post-render read phase after textarea sizing. Guard against destruction or a replaced scroll root. Verify build and diff; user tests repeated changes with empty/populated timelines and active/inactive edge locks.

Follow-up spacing fix: the newest-first composer overrides the normal 20 px top margin to zero. Give the empty message a dedicated class and restore 20 px only for a composer immediately following that message. Verify with the production build and diff check; user compares the gap in both sort orders.

Subsequent user feedback: remove the trailing gap below the buttons for an empty newest-first timeline. Apply `note-composer-top` only when newest-first has visible entries. Empty timelines use the ordinary form top margin and no composer bottom margin, making the additional adjacent-sibling override unnecessary. Preserve spacing between the composer and visible entries. Verify build and diff; user checks empty and populated timelines in both orders.

Verification: `git diff --check` passed. `npm.cmd run build` passed outside the sandbox after its initial directory-access failure; production separation verification passed. Existing initial bundle budget exceeded by 20.04 kB; Supabase configuration is absent in this worktree. Frontend suites and visual checks were not run per project instructions.

Review: the message is inside the single shared composer template before the form, rendered once through mutually exclusive sort-order branches. Input remains available and existing loading/error guards remain. Existing local filter interaction fixes are preserved. User interaction acceptance remains pending.
