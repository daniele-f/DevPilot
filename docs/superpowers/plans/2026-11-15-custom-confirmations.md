# Custom confirmations implementation plan

**Goal:** Replace the three browser confirmations using the approved DP #10000055 requirements.

**Architecture:** A reusable Angular confirmation component uses existing modal styles and CDK focus capture. ItemPanel retains the pending action and rechecks busy guards before proceeding. Its underlying sheet is inert while the confirmation is open.

**Constraints:** Preserve messages and triggers. Do not change other dialogs. Frontend tests and browser verification belong to the user. Preserve existing workspace changes.

- [x] Add the confirmation component with safe initial focus, Escape cancellation, focus trapping and restoration.
- [x] Replace the note Escape, story close and archive confirmation calls, preserving their original guards and actions.
- [x] Run the production build and static checks; review the focused diff.
- [x] Hand off all three flows, keyboard behavior and busy-state checks to the user.

## Follow-up: arrow-key options

- [x] Add a shared directive for wrapping Left/Up and Right/Down navigation between enabled confirmation buttons, without activation.
- [x] Apply it to unsaved-change dialogs, note removal and project deletion; keep text-field arrow handling unchanged.
- [x] Verify the production build and static whitespace checks. Build passed with the existing bundle-budget warning (696.48 kB / 650 kB).
- [x] Hand off arrow navigation and keyboard regression checks to the user; no frontend suite or browser verification run.

