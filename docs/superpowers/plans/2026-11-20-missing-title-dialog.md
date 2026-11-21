# Generate title dialog implementation plan

**Goal:** Right-align generation, confirm both suggestions once, and discard all AI changes on cancellation.
**Architecture:** Keep suggestions local to MissingTitleDialog until a single final confirmation emits both values to ItemPanel. Preserve abort and request-version protection against late responses.
**Tech stack:** Angular, TypeScript, existing dialog styles and focus trap.
**Spec:** Story #10000146 description and notes supplied in this session.

- [x] Move generation into the footer alongside left-aligned status; remove per-field confirmation controls.
- [x] Apply title and description together through one confirmation event; leave the draft untouched on Cancel/Escape.
- [x] Add Enter/Ctrl+Enter handling with composition, repeat, disabled-state and native Cancel/link safeguards.
- [x] Run production build and whitespace checks; leave frontend suites and visual/interaction verification to the user.

Review focus: cancellation during requests, late responses, retries after errors, repeated keyboard events, existing-story continuation and new-story creation.

Verification: `npm.cmd run build` passed (after sandbox access retry), including production separation verification. Initial bundle size warning: 814.51 kB against 650 kB. `npx.cmd --no-install tsc -p tsconfig.spec.json --noEmit` and `git diff --check` passed. Frontend suites and browser checks were not run, per project instructions.

Review: primary button is retained across generation so keyboard focus survives the label change; Cancel keeps native Enter activation. Draft mutation occurs only in the accepted-event handler. Cancellation aborts locally, requests server cancellation, and increments the request version so late responses cannot restore suggestions.

## Keyboard follow-up (2026-11-21)

User requested full keyboard support. Static inspection found that native disabling of the focused primary button can lose focus during generation, and footer arrows were not implemented.

- [x] Keep the primary action focusable using `aria-disabled`; existing action guards prevent duplicate requests and confirmation while working.
- [x] Support arrow keys and Home/End between footer actions, including while generation is pending; preserve native Tab/Shift+Tab, Space activation, and suggestion scrolling.
- [x] Contain keyboard events so background shortcuts cannot open over the dialog. Keep Escape and Enter guards for composition and repeated keys.
- [x] Add visible keyboard instructions and focus indication for suggestion regions.
- [x] Re-run production build, TypeScript static check, and whitespace check. User owns frontend suites and interaction checks, including focus return to the story editor.

Follow-up verification: `npm.cmd run build` passed, including production separation verification (initial bundle warning: 825.31 kB / 650 kB). `npx.cmd --no-install tsc -p tsconfig.spec.json --noEmit` and `git diff --check` passed. No frontend test suites or browser interaction checks were run.

## Revised user scope (2026-11-21)

Latest feedback supersedes single-confirmation and focusable-preview requirements.

- [x] Remove keyboard hint and its ARIA reference; add an accessible top-right close icon using the existing cancel path.
- [x] Make suggestions plain non-focusable text. Use the dialog's existing scrolling rather than separate preview scroll areas, which browsers can automatically add to the focus order.
- [x] Provide primary “Create with title and description” and secondary “Create with title only” actions (use “Continue” for existing stories). Title-only acceptance omits the description from the event, leaving the draft and its confirmation state untouched.
- [x] Preserve focused-button Enter/Space activation, primary Ctrl+Enter, footer arrows and Escape cancellation.
- [x] Run build, static TypeScript and whitespace checks; hand off interaction/visual verification to the user.

Revised-scope verification: production build and separation verification passed (825.31 kB initial bundle, 650 kB warning threshold); TypeScript spec compilation and whitespace checks passed. Interaction and visual checks remain pending for the user. No frontend suites or browsers were run.

## Outside dismissal and action styling (2026-11-21)

- [x] Route outside clicks through the same cancellation path as X/Cancel/Escape, including abort and late-response protection. Require the press and click to target the backdrop so inside clicks and selection drags do not dismiss.
- [x] Give title-only creation an accent-colored outline and label, distinct from neutral Cancel and filled primary creation.
- [x] Run production build, TypeScript and whitespace checks; user verifies dismissal and visual distinction.

Verification: final production build and separation verification passed, with the existing 825.31 kB / 650 kB bundle warning. TypeScript static compilation and whitespace checks passed. No browsers or frontend test suites were run.
