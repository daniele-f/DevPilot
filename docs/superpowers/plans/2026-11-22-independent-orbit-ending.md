# Independent Orbit Ending Implementation Plan

**Goal:** Implement the approved brainstorm: end duration sets the total ending time.
**Architecture:** Retain CSS orbit progress and retime only its current iteration remainder to 75% of total. Dock the box immediately for 25%, then dock the arrow for the final 25%, using independent CSS states.
**Tech Stack:** Angular, CSS, Web Animations API.
**Spec:** Approved brainstorm thread 21f3c555-650c-431d-9410-ca7c13156293.

## Constraints and review focus
No browser or frontend test suites. Preserve normal settings, paused ending, reduced motion, Restart and destruction cleanup. No extra loop. Keep the 100–20000 ms range and validation. Preserve existing worktree changes.

## Tasks
- [x] Update loading-gallery.ts to settle the box immediately and finish only the current arrow orbit in 75% of total, with a final 25% settle. Use a shared document timeline deadline.
- [x] Update loading-gallery.css with separate docking states; clear both on Restart/cancellation.
- [x] Label the slider as total ending duration in loading-gallery.html.
- [x] Run production build and diff checks; user checks timing at different phases, paused playback, Restart and reduced motion.

Verification: production build and production-separation check passed; initial bundle budget warning remains. git diff --check passed. Frontend suites and browsers were not run. User verification remains pending for visible timing, paused ending, Restart, offsets, and reduced motion.

## Approved revision: finish together

**Goal:** Both elements reach the icon pose at the selected total ending deadline.
**Architecture:** Keep independent docking states and the shared document timeline. Pass an explicit duration to the existing settle helper: box starts immediately for the full total; arrow starts at 75% for the final 25%.
**Spec:** Latest approved proposal in brainstorm thread 21f3c555-650c-431d-9410-ca7c13156293, superseding the first-quarter box settle above.

- [x] Review current timing and preserve existing settings, reduced motion, Restart and cleanup.
- [x] Update `src/app/ui/loading-gallery.ts`: parameterize settle duration; use total for box and total / 4 for arrow. Both end at started + total.
- [ ] Run production build and git diff --check. Do not run frontend suites or browsers.
- [ ] User verifies 100/500/2000 ms endings from different phases, paused endings, Restart and reduced motion. At 500 ms box moves for 500 ms; arrow orbits for 375 ms then settles for 125 ms.

Revision verification: `npm.cmd run build` passed, including production separation (initial bundle-size warning remains). `git diff --check` passed. The box deadline is started + total; the arrow deadline is started + .75 * total + total / 4, the same instant. Frontend suites and browsers were not run; visible synchronization remains for user testing.

## Arrow direction control

User request: add linked slider/number direction controls, 0–360 whole degrees, default 0 pointing right; label the icon ending angle. Use clockwise positive angles, so the existing -10 degree resting pose is labeled 350 degrees.

Plan: add validated direction state in loading-gallery.ts and controls in Arrow Animation; bind a separate CSS rotate property on both tip-spin SVG layers, preserving their existing flip transform and path. On arrow docking, animate that extra rotation to zero on the same final-quarter timeline, so the fixed icon pose and synchronized finish remain intact. Restart restores the selected direction. Keep invalid edits from replacing the last valid angle. Run production build and diff checks; user tests cardinal angles, 360/0 equivalence, endings and Restart. No browser or frontend suites.

Direction-control verification: git diff --check passed. Frontend visual and interaction criteria remain pending for user testing, including clockwise cardinal angles, matching 0/360 headings, last-valid input, synchronized docking and restored direction after Restart.

## Optional red orbit path

Add a native Show arrow path checkbox to Arrow Animation, initially off. Derive SVG path data from the same centered CSS motion path for each of the 20 variants. Render a noninteractive red SVG line inside the existing front arrow tilt layer, after its arrow carrier so ending-pose measurements still target the arrow. Apply the same X/Y offsets; hide during docking and restore on Restart if selected. Toggling only mounts the guide, leaving animation tracks and settings intact. Verify production build and diff; user checks alignment with offsets/tilt, keyboard toggle, pause, ending, Restart and both themes.

## Branding-icon end-state labels

Add compact inline reference text to each setting's existing label: total ending duration reports selected completion time; tilt duration reports stopped; tilt angle reports fixed 350° (-10°), no rocking; both position axes report 0 px offset; path reports hidden; direction reports 350°; crossing and outer-end timing report stopped/no orbit. These requested labels supersede the earlier removal of persistent copy only for end-state references. Keep configured signals, validation and animation unchanged. Verify build/static checks; user checks readability in both columns, themes and narrow layout.


## Signed direction range

Extend both native direction controls and whole-degree validation to -360 through 360. Retain default zero, last-valid handling, fixed icon end angle and Restart settings. Verify production build and diff; user checks negative angles, bounds, invalid edits and ending/Restart.


## Independent fixed box angle

Add linked native range/number Box angle controls (-360 to 360 whole degrees, default zero), validation retaining the last valid value, and Icon: 350 degrees (-10 degrees) label. Apply rotation to the box inside the independent tilt layer, so zero angle/tilt is horizontal. Capture this rotation for the full-duration box settle and restore the configured angle on Restart. Verify production build and diff; user checks zero tilt, signed angles, invalid input, ending and Restart.


## Rear path color

Overlay blue on the existing red SVG guide from 25% to 75% of normalized path length, matching the orbit progress boundaries used by the rear arrow. Reuse exact geometry and existing offset/tilt wrapper; preserve toggle, docking and Restart. Build and diff checks; user verifies rear blue/front red across variants and settings.

## Icon start collection and reliable pause

Retain Orbit and add 20 Icon start comparisons. Use a path seam at the branding arrow center, a fixed -10 degree arrow layer, and the same tip-pivot flip/depth/visibility tracks. Keep separate per-tab timing, path visibility, swing and playback state. Start the new box at -10 degrees with zero swing. Hide extra Orbit-only positioning/orientation controls in Icon start. Disable switching during ending; restore each tab's stopped/paused state when remounting. Explicitly pause/play Web Animations tracks because imperative play overrides CSS animation-play-state after Restart. Verify production build and static checks; interaction and visual checks remain with the user.

## Optional perspective scaling

Expose the existing gradual orbit-depth scale as a native Arrow Animation checkbox, enabled by default to retain the current perspective. Keep one signal per collection. Multiply only the depth contribution by its 0/1 value, leaving the orbit clock, flip, visibility and path geometry untouched. Docking already restores full branding size. Preserve the setting through Restart and tab switching; include an Icon: full size label. Verify production build and static scale calculations; frontend visual testing remains with the user.

## Selected production loader

User selected Orbit / 01 Original orbit and screenshot settings. Extract its animation and lifecycle into dp-brand-loader with fixed crossing 500 ms, outer ends 700 ms, arrow tilt 5 degrees / 3000 ms, box tilt 25 degrees / 7000 ms and ending 500 ms. Keep zero offsets and angles, depth .65, shrinking on and path absent. Retain synchronized ending, pause/resume, restart, destruction cleanup and reduced motion. Replace gallery with a single theme-aware preview using the reusable component; remove comparison data and tuning UI. Document import, accessible label, ending and completion event for future loading states. Do not change unrelated loading workflows in this story. Build and static checks, then user visual review against screenshots.
## Use the selected loader during sign-in and testing preparation

Mount BrandLoader in the sign-in form only while its existing busy state is active in sign-in mode. Keep authentication, validation and error recovery unchanged. Mount a contextual preparation loader while the prepare workspace action holds the existing working lock, including its automatic preview startup. Track preparation separately from other workspace actions, clear it in finally and on card changes, and retain existing disabling behavior. Remove indicators immediately when work releases the controls; do not delay navigation or unlocking for an ending animation. Document both uses. Validate the production build and diff; user verifies login success/failure, prepare success/failure and switching cards. Initial project loading and preview startup are suggestions only.
## Restore the red and blue travel line

Show the travel guide on the shared loader, including preview, sign-in and testing preparation. Derive SVG path data from the same CSS path as arrow movement. Place the guide after the arrow carrier in its front tilt wrapper to preserve docking measurements. Render red with a blue normalized 25%-75% rear segment. Hide on arrow docking and restore on Restart. Keep timing, playback and reduced-motion behavior unchanged. Validate production build and diff; user checks alignment, colors and ending/restart.
## Restore full preview controls

Keep the single Original orbit and shared request loaders. Restore the preview's collapsible Arrow/Box columns and Position, Orientation, Tilt and Animation groups, linked range/text controls, independent position resets, path/shrink toggles, end duration and branding reference labels. Use an instance settings input on BrandLoader with the approved preset as default. Preview settings are local, validated whole numbers; invalid edits retain the last valid setting. Disable tuning while ending/stopped; Restart restores configured values. Existing shared ending logic reads selected duration. Run production build and diff checks; user owns interaction, responsive and visual checks.
## Restore two single-option previews

Restore Orbit and Icon start tabs with only their first variants. Retain Original orbit for application loading states. Give each preview independent settings and validation drafts, remount the loader on tab changes, and prevent switching during ending. Restore Icon start's centered path (86, -1.55 vertical adjustment), fixed -10-degree arrow orientation and default zero box swing; expose its original timing, swing, path, shrinking and ending controls. Keep Orbit's full controls. Add tab keyboard navigation and selected/focus states. Verify with production build and static diff checks; user checks both motions and independent controls.
## Select Icon start and center box swing

Keep only Icon start's first preview and controls. Use its geometry and fixed -10-degree arrow orientation as the shared loader default for sign-in and preparation too. Set default box swing to 25 degrees over 7000 ms with zero base box angle, producing absolute -25/+25-degree extrema. Preserve the docking wrapper's -10-degree pose and existing full-duration box settle plus 75/25 arrow ending. Remove obsolete tab navigation and independent tab state, keep local preview settings, and refresh reuse documentation. Verify production build, diff and static rotation/default checks; leave frontend testing to the user.
