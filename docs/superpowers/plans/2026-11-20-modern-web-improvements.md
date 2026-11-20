# Modern web improvements implementation plan

**Goal:** Implement the seven recommendations approved in the Modern Web Guidance audit.

**Architecture:** Keep Angular signals and the existing textarea/Markdown adapters. Use native dialogs for simple blocking forms and confirmations; retain the complex story sheet and isolate its background. Derive image dimensions from stored bytes without rewriting existing notes. Keep the sanitization policy unchanged.

**Constraints:** No browser use or frontend test execution. Work in the current chat. Verify production builds, static typing, dependency deduplication, and image API behavior. Leave the card Ready for Review, assigned to the user, without marking Done.

## Tasks

- [x] Make Settings lazy using a template-reference query, preserving section navigation.
- [x] Add a shared native-dialog directive for project, shortcut and confirmation dialogs. Isolate the app shell for remaining custom modal sheets/drawers and preserve focus return and dirty-form confirmation.
- [x] Align the direct marked version with Tiptap's compatible version, without changing parser policies.
- [x] Add backend image dimension metadata with backend regression checks. Reserve image space before loading saved images and defer offscreen image downloads; keep visible images eager.
- [x] Pause Codex overview polling while hidden/offline, resume promptly, and back off failures without overlapping requests.
- [x] Memoize board lane groups and avoid rich-editor synchronization when its inputs and source state are unchanged.
- [x] Add a visible-on-focus skip link to the workspace.
- [x] Build with statistics, type-check test sources without running frontend tests, inspect the diff and record user review instructions on the card.

## User review

Check Settings section links, keyboard skip navigation, project/shortcut dialogs, nested discard confirmation, story editing and Markdown rendering, attachment loading/scroll stability, and status refresh after switching tabs or going offline. Native modal focus/stacking and screen-reader background isolation need user acceptance.

## Follow-up: checklist access with an open story

The preview checklist was outside the story focus trap and explicitly inert while a story was open. Render the checklist through a projection slot inside the story dialog while it is open, and in its existing workspace location otherwise. Keep its manual popover positioning, left docking beside the side panel, fullscreen docking preference, and saved minimize state. Nested confirmations continue to isolate the story and its checklist together. Stop checklist keyboard/wheel events from invoking story dismissal and scroll handlers, and contain native scroll chaining. Verify with production build, static typing and diff checks; pointer, keyboard and fullscreen behavior remain user checks.

Follow-up verification passed: production build and separation check, TypeScript static checking of test sources, diff whitespace check, and all nine backend image tests. Initial bundle is 742.87 kB with the existing 650 kB warning. Browser and frontend suites were not run. User review: open a story in the preview, reach the Acceptance checklist by click and Tab, change a criterion, minimize/restore it, and repeat after expanding the story to fullscreen. Check that scrolling the checklist does not scroll the story, and that nested discard confirmation still blocks the underlying controls.

## Verification in the story workspace

- Recovered the previously implemented, uncommitted story files from the original checkout into this isolated story workspace; the branch alone did not contain them. The original checkout was left unchanged.
- Fresh `npm run build` passed, including production separation verification. Settings appears as a distinct 16.84 kB lazy chunk. Initial bundle: 742.46 kB; the existing 650 kB warning remains. No Supabase configuration is present in this workspace, so the generated production config shows setup instructions.
- Fresh `tsc --noEmit -p tsconfig.spec.json`, `git diff --check`, and all nine backend tests in `note-images.test.mjs`, `card-images.test.mjs`, and `codex-images.test.mjs` passed. No browser or frontend suite was run.
- `npm ls marked image-size` confirms a single deduplicated marked 17.0.6 shared with Tiptap, and backend image-size 2.1.0.
- Reviewed the recovered changes against the seven recommendations and current Modern Web Guidance for native dialogs, inert background content, and image loading. Interaction, focus, sanitization rendering, and unsaved-change acceptance remain for user testing.

## Earlier implementation record

- Production build and development-code separation verification passed. Final initial bundle: 742.46 kB raw / 183.67 kB estimated transfer (audit baseline: 770.33 / 190.15). The 650 kB warning remains; its threshold was preserved. Story editor: 755.00 kB raw (baseline: 805.84).
- `tsc --noEmit -p tsconfig.spec.json` and `git diff --check` passed. Frontend tests and browsers were not run.
- Nine backend image checks passed, including image access control, metadata, invalid content, materialization and symlink handling. A sandbox rerun initially blocked local HTTP connections with EACCES; the authorized localhost rerun passed all nine without skips.
- Settings is a distinct lazy chunk; `npm ls marked image-size` confirms one shared marked 17.0.6 compatible with Tiptap. Image-size 2.1.0 is used only by the local backend, with no new transitive dependencies. No database migration is required.
- Kept the complex story editor and drawers as custom overlays with background inertness. Project forms, shortcuts and discard confirmations use native dialogs. Kept dirty-form guards and safe initial confirmation focus.
- Kept a cheap post-render state check for rich text because ngModel changes textarea properties; attribute observation alone would miss external edits. Actual editor synchronization is skipped when relevant state is unchanged.
- Fresh static review found two issues, both resolved: latest Settings section requests now survive lazy loading, and failed deferred panels have dismiss actions that release background isolation. Final static review reported no actionable remaining findings.
- Updated async image component tests and a test-only jsdom dialog lifecycle stub for the user's frontend suite. Native focus/stacking behavior remains part of user acceptance.
