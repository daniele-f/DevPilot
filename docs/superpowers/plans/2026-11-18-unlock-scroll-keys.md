# Unlock story scrolling with keys

Goal: Page Up/Home release bottom following; Page Down/End release top
following. Navigation toward an already reached edge preserves or activates
that edge's lock, including when focus remains on a footer arrow. Preserve editing and modified
shortcuts, and leave wheel, touch, space, and arrow-key behavior unchanged.

Approach: Listen on the story dialog instead of only its scroll area. For the
four navigation keys, reuse directional unlock/lock helpers before navigation,
matching wheel and touch behavior. A key that reaches an edge from the middle
does not lock until a subsequent press toward that edge.
Keep native scrolling within the content; scroll the content explicitly when
focus is outside it because the header and footer are sibling elements.

- [x] Add frontend regression cases for both locks, all four keys, footer focus,
      same-direction preservation, unlocked edges, and unlocked middle positions,
      editable targets, and modified keys. Do not run frontend test suites.
- [x] Update the dialog binding and keyboard handler in item-panel.ts.
- [x] Run production build, TypeScript static checks, and diff checks.
- [x] Hand off interaction testing to the user.

Latest revision verification: production build and production separation verification passed;
initial bundle exceeded its 650 kB warning budget by 27.73 kB. TypeScript
checking of tsconfig.spec.json and git diff --check passed. Frontend suites
were not run, as required by project preferences. Interaction acceptance is
pending user testing. Latest feedback supersedes unconditional unlocking.
Review confirmed directional unlock/lock happens before navigation, with footer
events using the story scroll area for the boundary check. Frontend regression
cases cover opposite/same directions and unlocked edges/middle positions.
