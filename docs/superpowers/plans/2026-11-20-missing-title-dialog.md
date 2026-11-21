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
