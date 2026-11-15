# Need attention drawer implementation plan

Goal: Replace the bland activity dropdown with the right-side drawer requested in DP #10000068 feedback.

Design: A 390px drawer, narrower than the 570px story panel, with a subtle backdrop and slide/fade entrance and exit. Nonempty groups contain accented story cards with project, number, status and compact existing actions. Hover or keyboard focus reveals a detail card to the left; touch users use Details. On narrow screens the detail card fits inside the viewport. Outside click and Escape close the drawer. Reduced motion removes travel animation.

Approach: Extract a standalone Angular activity-drawer component rather than grow the root template. Reuse the existing overview polling, cross-project story navigation and prepared-version approval. Fetch authoritative per-story Codex state for details; never interpret command text as HTML or execute it. No new backend API is necessary.

Constraints: No browser/manual UI verification or frontend suites. No dismissal feature, auto acceptance, merge, commit or publishing of this implementation. Keep account isolation and archived-story filtering. User owns frontend acceptance.

- [x] Extract drawer template and scoped styles; wire inputs and existing action outputs in app.ts/app.html.
- [x] Add hover/focus/touch details with loading/error states, current summary, approval reason/command and questions; guard stale asynchronous responses and refresh while selected.
- [x] Add backdrop, focus containment/restoration, Escape, enter/leave animation and reduced motion; suppress empty group headings and show one overall empty state.
- [x] Run production build, existing Codex backend suite and diff checks. Review narrow-screen and keyboard handling statically; report user test steps.

Review focus: Popup stays usable when moving pointer onto it; stale requests cannot overwrite another story; unavailable details retain Open story; empty groups do not render; commands wrap safely; focus remains within drawer/detail overlay and restores to the trigger.

Verification: production build and production separation check passed; drawer is a 22.50 kB lazy chunk and initial bundle is 638.75 kB (below the 650 kB warning budget). All 33 Codex backend tests passed. Angular compilation and git diff --check passed. Frontend suites and browser verification were not run.

Implementation decisions: current detail state is fetched only for the selected story and refreshed with overview updates; stale responses are ignored. Narrow screens use a detail sheet within the viewport. Focus containment uses the existing CDK pattern. Existing prepared-version merge approval is retained.
