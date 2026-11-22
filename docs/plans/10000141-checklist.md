# Card checklist checking

Keep the existing checklist and autosave behavior. Pass each checkbox's new value explicitly to its handler, apply it only after the save guards pass, and use the same guards to disable the control. Preserve user attribution and the existing error/retry flow.

1. Add regression coverage for check/uncheck persistence, attribution, and blocked changes.
2. Update the checkbox binding and handler without changing other card fields.
3. Run the production build, static checks, and relevant backend checklist tests. Frontend tests and interaction acceptance remain with the user.

## Preview follow-up (2026-11-22)

Remove only the saving hint from the floating preview checklist. Keep native checkboxes interactive during saves, immediately display the user's choices, and serialize requests against the last confirmed revision. Coalesce pending changes for each checkbox to its latest state. Overlay pending choices over save responses so an older response cannot undo newer input.

Pause on save failures, retain pending choices, and offer Retry. Retry reads the latest source revision before resuming; if checklist text/order changed, discard the stale queue and ask the user to review the source checklist rather than applying indices to different criteria. Reset the queue on preview context changes and ignore obsolete responses. Polling must not replace pending choices.

Add frontend regression coverage without running frontend suites; run TypeScript checking, production build, and backend checklist tests.

## Delayed saving indicator

Show the existing small circle spinner beside the preview Acceptance count after a save queue has been active for 250 ms. Keep it visible throughout the queue, including while minimized, and hide it immediately when saving ends or fails. Cancel the timer on completion, preview changes, and destruction. Reuse the existing reduced-motion styling and add accessible status text. Add timing coverage without running frontend suites; verify with TypeScript and the production build.
