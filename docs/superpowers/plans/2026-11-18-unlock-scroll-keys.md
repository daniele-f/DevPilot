# Unlock story scrolling with keys

Goal: Page Up, Page Down, Home, and End release either active scroll arrow,
including when focus remains on a footer arrow. Preserve editing and modified
shortcuts, and leave wheel, touch, space, and arrow-key behavior unchanged.

Approach: Listen on the story dialog instead of only its scroll area. For the
four navigation keys, stop following the edge without immediately relocking.
Keep native scrolling within the content; scroll the content explicitly when
focus is outside it because the header and footer are sibling elements.

- [x] Add frontend regression cases for both locks, all four keys, footer focus,
      editable targets, and modified keys. Do not run frontend test suites.
- [x] Update the dialog binding and keyboard handler in item-panel.ts.
- [x] Run production build, TypeScript static checks, and diff checks.
- [x] Hand off interaction testing to the user.

Verification: production build and production separation verification passed;
initial bundle exceeded its 650 kB warning budget by 27.53 kB. TypeScript
checking of tsconfig.spec.json and git diff --check passed. Frontend suites
were not run, as required by project preferences. Interaction acceptance is
pending user testing. Review confirmed the four keys return before edge
relocking and that editing, modifiers, and prevented events remain excluded.
