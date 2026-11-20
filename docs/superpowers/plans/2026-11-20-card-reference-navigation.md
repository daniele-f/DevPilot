# Card Reference Navigation Follow-up

**Scope:** User feedback on DP #10000027: preview matching references inside inputs, slide linked cards in from the right, and provide a left-arrow below the scroll controls that slides the current card out and returns to the previous card.

**Approach:** Extend the shared reference controller with continuous hover detection and native field text hit testing. Keep a session-only stack of saved card identities and scroll/fullscreen positions in App. Remount the single active ItemPanel on reference visits; use its existing unsaved-change guard in both directions. Animate the sheet using the Web Animations API, skipping motion when reduced motion is requested. Ordinary close/project navigation clears the reference stack.

- [x] Add hover hit testing for native text fields and continuous hover handling for rich-editor reference anchors. Keep text, selection, and code/URL exclusions intact.
- [x] Add single-panel reference history, entry/exit motion, and the back control below the scroll arrows. Preserve previous card position; handle missing targets and cancellation without losing the current card.
- [x] Add frontend regression specs without executing frontend suites; run production build, app/spec TypeScript checks, and diff checks. Review changes and hand off input hover, linked-card motion, repeated Back, and unsaved-change paths for user testing.

Existing four user-checked acceptance criteria remain checked; new interaction and visual criteria require user testing. No browser operation or card MCP writes.

Verification: production build and production separation check passed; initial bundle 755.98 kB exceeds the 650 kB warning budget. App/spec TypeScript checks and diff checks passed. Static code review reported no confirmed substantive issues. Frontend specs were written and type-checked, not executed. User testing remains: native/rich input hover, slide-in, repeated Back/slide-out, reduced motion, short cards without scroll arrows, and Keep editing/Discard changes.

## Second user feedback

The user reports input hover still fails, motion is janky, and Back must be a separate button. Add an Open card action to the preview.

- [x] Register rich editors with model-based reference hit testing, retaining native-field probes and code/URL exclusions. Keep hover alive across routine index refreshes.
- [x] Add an accessible preview Open card action and preserve pointer/keyboard access to the popup.
- [x] Replace separate panel animations with one transition coordinator: prepare target content, freeze an inert visual copy of the current card, render the next card, then slide the new card in or the visual copy out over its actual width. Use the same duration/easing and honor reduced motion. Keep one live editor.
- [x] Render Back outside the scroll-button group with its own border/background, positioned underneath it. Add regression specs, run permitted builds/static checks, and obtain static review. Leave visual acceptance to the user.

Second-follow-up checks: production build/separation check and app/spec TypeScript checks passed; initial bundle 760.70 kB exceeds the 650 kB warning budget. Static review reported no substantive findings. Regression specs cover model-based hover across formatting, protected code/URLs, paragraph hover events, popup navigation, shared reversed motion, and reduced motion; they were type-checked, not executed. User should retest input hover, click Open card from the popup, navigate forward/back repeatedly, and verify the separate Back control and reduced-motion behavior. ArrowDown from a focused reference moves focus to the popup action; Escape closes it.

## Third user feedback

- [x] Share notification action styling with the popup, rename its action to Open story, and include the same arrow icon.
- [x] Route the top-right X through Back when reference history exists, keeping ordinary close behavior on the first card and preserving the unsaved-change guard.
- [x] Add a frontend regression spec, type-check it without executing frontend suites, run the production build, and hand off the new interactions for user testing.

Third-follow-up verification: production build/separation, app/spec TypeScript, and diff checks passed. Initial bundle 761.13 kB exceeds the 650 kB warning budget. Focused static review found no substantive issues. The new regression spec was not executed. User checks: compare the popup Open story action with notifications, use X to return through linked cards, check Keep editing/Discard changes, and confirm X closes the first card normally.

## Outside-click follow-up

Route the backdrop and X through the same guarded panel-dismiss handler. Reuse the existing navigation regression spec for both controls, covering Keep editing, Discard changes, previous-card restoration, and closing the first card. Preserve the six criteria now checked by the user; reconcile the pending popup criterion to the approved Open story wording and add the shared dismissal behavior. Run build and static checks; frontend interaction remains for user testing.

Implemented. Production build/separation, app/spec TypeScript checks, and diff checks passed; the 761.13 kB initial bundle still exceeds the 650 kB warning budget. Frontend specs were type-checked, not executed. User check: open a linked card, click outside to go back, test both unsaved-change choices, and click outside the first card to close it.

## Fullscreen layering follow-up

User scope: keep the previous fullscreen card visible behind a smaller linked card. On every further reference visit, promote the current card to the original fullscreen dimensions and place the newest card at the smaller size. Preserve Back/X/outside-click history and unsaved-change handling.

- [x] Track the active fullscreen card's smaller presentation in visit positions. Use the existing 95vw/95dvh fullscreen size for underlying cards and a centered 90vw/90dvh size for the active linked card.
- [x] Retain inert underlay snapshots for reference history, promote each new underlying fullscreen card, and restore the correct older underlay on Back. Keep one live editor; clear visual history on ordinary close/account/project changes. Reduced motion still preserves layering without animations.
- [x] Extend frontend regression specs without running frontend suites; run build and app/spec static checks, review lifecycle/cancellation, and hand off repeated fullscreen navigation/back testing.

Fullscreen follow-up verification: production build/separation, app/spec TypeScript checks, and diff checks passed. Initial bundle 762.86 kB exceeds the 650 kB warning budget. Focused static review found no substantive issues. Frontend specs were not run. User check: expand A fullscreen, follow A → B → C → D, verify each newest card is smaller and its parent fills the original size underneath, then return through Back/X/outside clicks. Also check reduced motion and that closing the chain removes the underlying cards.

## Subcard resize and note-title hints

- [x] Animate incoming fullscreen subcards from the larger geometry to the smaller geometry, and shrink the returning parent from its enlarged underlay geometry. Reuse promotion motion, timing, cancellation, and reduced-motion handling.
- [x] Add subtle, truncated title hints next to generated references in saved NoteContent only. Create hint text through DOM textContent, keep code/URLs untouched, and never modify the stored Markdown or rich-editor document. Renamed/deleted cards must update hints.
- [x] Add frontend regression specs without running frontend suites, run build/app/spec static checks, obtain focused static review, and hand off resize and edit/display checks to the user.

Resize/title-hint verification: production build/separation, app/spec TypeScript checks, and diff checks passed; initial bundle 763.90 kB exceeds the 650 kB warning budget. Focused static review found no substantive issues. Specs cover resize transforms/origin cleanup, safe title text, rename/delete refreshes, and hidden hints during editing; they were not executed. User checks: repeated fullscreen links and Back (including reduced motion), then a saved note containing a reference, its edit view, and cancel/save without added title text.

## Shared side-panel mode

- [x] Notify App when the user toggles the active panel out of fullscreen. Update all saved visit positions and the active position to side-panel mode without remounting the editor or changing its draft.
- [x] Convert retained visual underlays to side-panel dimensions, preserving history alignment. Back/X/outside-click returns and new links must keep side-panel mode.
- [x] Add regression coverage without running frontend suites, run permitted build/static checks, and hand off a multi-card collapse/back test to the user.

Shared-mode verification: production build/separation, app/spec TypeScript checks, and diff checks passed. Initial bundle 764.41 kB exceeds the 650 kB warning budget. Focused static review found no substantive issues. The regression spec was type-checked, not executed. User checks: open fullscreen A → B → C, minimize C, verify new links and Back/X/outside-click returns remain side panels, and verify an unfinished edit survives the mode switch.

## Hint badges and bidirectional shared mode

- [x] Use a normal hyphen in generated title hints and add a muted border/background badge treatment, preserving safe text rendering and editor exclusion.
- [x] Apply both fullscreen and side-panel changes to every saved position and the active view without remounting. Fullscreen roots retain the larger size; active/history subcards use their smaller presentation when restored.
- [x] Retain inert visual history for side-panel visits too, so a side-only chain can later expand with the correct parent visible. Update all underlay size classes in either direction, preserving cancellation, reduced motion, and bounded cleanup.
- [x] Update frontend regression specs without executing frontend suites; run build/static checks and obtain focused review.

Bidirectional-mode/hint verification: production build/separation, app/spec TypeScript checks, and diff checks passed. Initial bundle 764.51 kB exceeds the 650 kB warning budget. Focused static review found no substantive issues. Frontend specs were type-checked, not executed. User checks: start a side-panel A -> B -> C chain, switch both modes repeatedly, verify drafts survive, then return using Back/X/outside clicks. Inspect the hyphen and hint badge in saved notes and confirm hints disappear while editing.

## Editable cursor and hint separator follow-up

- [x] Override reference pointer styling within editable content with the text cursor; native fields retain their normal cursor and preview handling remains unchanged.
- [x] Render title-only hint text, retaining badge styling and display-only behavior; update existing serialization expectations.
- [x] Verify production build, application/spec TypeScript, and whitespace checks. Frontend cursor/preview and saved-note visual checks remain with the user.

Verification passed: production build/separation, app/spec TypeScript, and git diff --check. Existing bundle warning: 764.66 kB against 650 kB. Frontend suites were not run. User check: hover references in native inputs and rich editors, confirm text cursor and preview; check title-only badges in saved notes and no hints while editing.
