# Card checklist checking

Keep the existing checklist and autosave behavior. Pass each checkbox's new value explicitly to its handler, apply it only after the save guards pass, and use the same guards to disable the control. Preserve user attribution and the existing error/retry flow.

1. Add regression coverage for check/uncheck persistence, attribution, and blocked changes.
2. Update the checkbox binding and handler without changing other card fields.
3. Run the production build, static checks, and relevant backend checklist tests. Frontend tests and interaction acceptance remain with the user.
