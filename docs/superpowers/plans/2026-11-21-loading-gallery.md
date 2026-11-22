# Loading animation gallery implementation plan

**Goal:** Compare 100 loading animations in five collections: 20 paper planes, 20 boxed logos, 20 coordinated arrow/box animations, 20 flights behind the box, and 20 tip-spin orbit variants.

**Architecture:** A standalone Angular gallery rendered in the workspace, opened from the project header. Reuse the existing filled brand SVG path. Keep board state mounted while the gallery is open, and destroy gallery animations when leaving. Inherit the shared palette and color scheme for the selected light or dark theme.

**Scope:** The story authorizes implementation and leaves location to the implementer. A numbered, named grid with a temporary favorite and a pause control supports comparison without changing the app's actual loading indicators. No backend or persisted preference is needed.

**Tech stack:** Angular signals, SVG, CSS transform/opacity keyframes; no dependencies.

- [x] Add gallery template and styles with 20 distinct motions, static reduced-motion defaults, selection and pause controls.
- [x] Wire project header entry, back navigation and focus restoration; leave gallery when selecting projects, settings or a story.
- [x] Run production build and git diff checks. Frontend tests and visual verification remain user-owned.

**User checks:** Open Loading animations from a project, compare all five tabs (01–20, 21–40, 41–60, 61–80, 81–100), select a favorite and switch tabs, pause/resume across tabs, use Left/Right/Home/End on the tabs, return to the board, and check narrow layouts, both themes and reduced-motion settings.

**Tip-spin orbit tab requested by user:** Add a separate fifth collection using the 20 orbit routes and perspective scaling. Keep the arrow larger in front and smaller behind. At each direction-change region, apply a full vertical-axis spin to a nested SVG with its transform origin at the arrow tip (20.389/22 of its viewBox width, vertically centered). The outer layer continues to control tangent heading, depth and occlusion. The original orbit tab remains unchanged. Permanent green outline, horizontal starting pose, pause/resume and static reduced-motion defaults also apply to the new tab.

**Tip-spin verification:** Production build and separation checks passed. Static checks found five collections of 20 entries (100 total), no missing compiled keyframes, a compiled reference to the spin animation and a pivot matching the SVG tip within 0.000001 percentage points. Diff check passed. Initial bundle warning remains (856.94 kB). The user should check turn timing, pivot appearance, perspective, pause/resume, keyboard tabs and reduced motion in the refreshed preview.

**Orbit tab, latest user-approved scope:** Number 61 starts with a horizontal dark arrow inside the tilted green box. The arrow always has a green outline and travels point-first along a smooth, continuous loop: exit right, travel on the rear layer behind the opaque box, reappear left and return to the starting point without stopping. Nineteen variations adjust orbit width, arc height, depth, box tilt, approach, pace and outline treatment. Two synchronized arrow layers sit on either side of the box in paint order; visibility swaps occur outside the box. Static defaults show only the horizontal front arrow in the box with its outline. Green/dark logo colors remain local to these previews; gallery surfaces follow the selected theme.

**Continuous orbit correction:** Replaced segmented transform keyframes and outline fades with closed cubic motion paths, permanent green strokes, linear offset-distance and automatic tangent rotation. Paths begin and end with a horizontal rightward tangent; the tilted box does not rotate the arrow. Static mathematical checks confirmed closure and matching nonzero tangent directions at every join for all 20 paths. Production build/separation and compiled keyframe checks passed; diff check passed. Initial bundle warning remains (855.92 kB). User should verify point-first travel, smooth loop seams, continuous outlines, behind-box occlusion, pause/resume and reduced motion in the refreshed preview.

**Orbit verification:** Production build and separation checks passed. Static analysis found four collections of 20 entries, all compiled animation references matched keyframes, and all four orbit phase animations were referenced. Diff check passed. Initial bundle warning remains (856.88 kB). Visual timing, occlusion, outline appearance, pause/resume and reduced-motion checks remain for the user.

**Expansion requested by user:** Keep the existing paper-plane tab. Add 20 whole-logo animations using the existing accent box and contrasting arrow, plus 20 independently animated arrow/frame combinations. The third collection uses an outlined, lightly filled box so the moving arrow stays visible outside its bounds. Mount only the active collection. Preserve one favorite and pause state across tabs; use global numbering for feedback.

- [x] Add three accessible tabs and 40 additional named compositions.
- [x] Add 20 box motion keyframes and coordinated combinations with existing arrow keyframes.
- [x] Preserve theme inheritance, static reduced-motion defaults and global pause/favorite behavior.
- [x] Build and inspect emitted styles: production build passed; static analysis confirmed 20 entries per collection, 60 total, and matching compiled keyframes for all 41 referenced motion classes. Diff check passed. Initial bundle warning remains at 850.61 kB. Frontend interactions and visual acceptance remain user-owned.

**Theme follow-up:** The user requested selected-theme support. Remove the gallery's local dark palette and forced dark color scheme; existing CSS variable references inherit the app's light/dark tokens. Verify with a production build, then ask the user to check both themes, including surfaces, text, planes, selection and controls.

**Verification:** `npm.cmd run build` passed, including production separation verification. Initial bundle is 826.49 kB, above the 650 kB warning budget and below the 1 MB error budget. `git diff --check` passed. Static inspection confirmed 20 unique motion names, 20 matching keyframes, the original brand path, and motion opt-in via `prefers-reduced-motion: no-preference`. No frontend tests or browser checks were run.

**Playback correction:** User reported all variants were static. Compiled output showed Angular scoped keyframe declarations but left names stored in custom properties unchanged. Explicit animation names inside the media query also remained unscoped; moving literal name declarations to top-level rules produces matching scoped references. Motion duration and infinite iteration remain enabled only without a reduced-motion preference, leaving the default zero-duration/static state otherwise. Production build passed; static inspection of the emitted bundle confirmed all 20 references match emitted keyframes. The initial bundle warning remains (837.39 kB). User playback, pause/resume and reduced-motion checks remain pending.

**Axis correction:** User clarified vertical axis. Updated the tip-spin keyframes to rotateY and the preview descriptions accordingly. Pivot, perspective, routes and timing are preserved. Production build, separation verification, static axis/pivot checks and diff check passed; bundle warning remains. User visual verification is pending.

**Latest Flip reference correction:** User identified Paper plane #09 Flip as the desired behavior. The fifth tab now directly reuses that exact flip keyframe (rotateY 0 to 180 degrees and back), with its existing tip pivot and orbit depth scaling. Disable tangent rotation on this tab's carrier so the flip alone changes heading. Removed the full-spin keyframes. Production build/separation and diff checks passed; compiled CSS confirms both #09 and the orbit child reference the same scoped flip animation. Bundle warning remains (856.86 kB). User comparison against #09 remains pending.

**Ground-plane tab:** User requested the next tab with the box level with the ground. Added Ground plane orbit (101�120), reusing the approved Flip orbit, tip pivot and front/back scaling. Only the new collection's box is laid flat in perspective with rotateX(65deg), without the previous in-plane tilt. Six collections now contain 120 entries. Production build/separation, static counts/transform inspection and diff checks passed; initial bundle warning remains (857.22 kB). User should compare the new tab with Tip spin orbit and check the box orientation, flip, pause/resume, reduced motion and themes.

**Ground-plane removal:** User corrected tilt to pivot and requested removal plus a replacement tab. Removed Ground plane orbit and its local transform; five collections (100 entries) remain. Build/separation and diff checks passed; source search confirms the removed tab and class are absent. Bundle warning remains. Replacement implementation awaits clarification of the desired box pivot: in-plane leveling, vertical-axis turning, or a bottom-edge hinge.

**Level-box replacement, clarified scope:** User selected a box facing the viewer with its bottom edge horizontal, then static. Added Level box orbit as the sixth tab (101�120), reusing the approved tip-pivoted Flip paths and perspective scaling. Only this tab's box has transform none and animation none. Ground plane orbit remains removed. Build/separation, static six-by-twenty collection counts, class binding, fixed-box rule and diff checks passed; initial bundle warning remains (857.23 kB). User should confirm the box stays level and still through a full arrow loop, then check pause/resume and reduced motion.

**Level-orbit centering:** User requested equal visible extension on either side. Tip-pivoted Flip displaces the projected silhouette, so a centered carrier path was not sufficient. Added a pure orbit-geometry helper that includes arc-length progress, CSS easing, the tip pivot, perspective, depth scaling and outline bounds. Level box orbit paths are offset individually to center their full-loop visible envelopes around the static box; other collections retain their routes. A denser 768-sample mathematical check found a worst left/right difference below 0.002 px across all 20 level variants (the first previously had a 12.47 px rightward center offset). Production build/separation and diff checks passed; bundle warning remains at 858.22 kB. User should visually confirm equal reach in the refreshed Level box orbit tab.

**Duration controls:** Added a native range slider and numeric-keyboard text field side by side immediately below the tab separator. Both update one duration value (default 5000 ms, whole milliseconds from 500 to 20000). Valid edits synchronize both controls; invalid text displays guidance while keeping the last valid duration. A shared CSS duration override updates all collections and keeps path, flip, depth and layer phases synchronized, without bypassing pause or reduced-motion handling. Production build/separation and diff checks passed; initial bundle warning remains (860.75 kB). User checks: drag slider, enter 1000 then 10000, confirm synchronized fields and changed playback speed across tabs; try blank, nonnumeric and out-of-range values; verify pause/reduced-motion and side-by-side layout in both themes.

**Controls panel:** User moved the controls from below the tab separator into an expandable left-side panel beside the suggestions. Added a labelled Animation controls aside containing the linked duration inputs, guidance/errors and pause/resume. Tabs remain above the panel/suggestions layout. At gallery widths of 760px or less, the panel stacks above suggestions. Shared theme tokens style the panel; duration and animation behavior are unchanged. Production build/separation and diff checks passed; initial bundle warning remains (861.93 kB). User should verify desktop panel placement, narrow-layout stacking, both themes, slider/text synchronization, invalid values and pause/resume.


**Position controls:** Add four labelled slider/number pairs for independent box and arrow X/Y pixel offsets (-60 to 60), shared across tabs, and reset. Compose offsets with existing transforms and shift orbit origins separately. Validate with production build and diff checks; user owns interaction and visual checks.
Production build and production-separation verification passed with the new controls; git diff --check passed. Existing initial bundle warning remains (865.01 kB). Pending user checks: independent positive/negative offsets, slider/number synchronization, reset, tab persistence, and playback/pause/reduced motion.


**Control sections plan:** Group shared duration and pause/resume into General; split independent position controls into Arrow and Box, ordered after General. Give each element its own position reset that preserves the other element. Retain shared state and responsive layout. Verify with production build and static checks; user checks grouping and reset isolation.
Verification: production build and production-separation check passed; git diff --check passed after removing a trailing blank line. Initial bundle warning remains (865.67 kB). User should verify General, Arrow and Box grouping, each reset affects only its own element, and shared duration/pause still apply across tabs.


**Shared angle plan:** Add linked slider/number controls in General (-180 to 180 whole degrees, default 0), preserving the last valid angle for invalid edits. Rotate the complete preview around its center in a separate wrapper so both parts and orbit paths remain coordinated; preserve playback and position settings. Build/static validation, then user checks positive/negative angles and zero reset across tabs.
Verification: production build, production-separation verification and git diff --check passed. Existing bundle warning remains (867.20 kB). Pending user checks: linked angle inputs, clockwise/counterclockwise rotation of both elements, 0-degree restoration, and preserved playback, positions and pause across tabs.


**Control cleanup plan:** Remove persistent duration, angle, position and motion hints and their description references; retain labels and conditional validation errors. Move the existing pause/resume button immediately below the panel heading, before General. Verify production build and static checks; user checks panel layout and pause behavior.
Static inspection confirms the hint text and dangling hint references are removed, one pause/resume button precedes General, and duration errors retain their accessible description. git diff --check passed.


**Animated shared tilt plan:** Replace fixed rotation with a smooth complete rocking cycle from negative to positive amplitude and back, default 10 degrees. Shared angle now sets a symmetric limit from 0 to 180; zero removes rocking. Keep the separate preview wrapper, use gallery duration, pause with all animations, and retain neutral static orientation for reduced motion. Validate build and compiled keyframe references; user checks rocking, controls and motion preferences.
Verification: production build/separation and git diff --check passed; compiled shared-tilt animation references match the Angular-scoped keyframes. Existing initial bundle warning remains (866.57 kB). Pending user checks: default -10/+10 rocking, changing amplitude, zero, invalid input, duration changes, pause/resume and reduced motion.


**Independent tilt duration plan:** Add linked slider/text controls to General for a full rocking cycle (500-20000 ms, default 5000). Keep validation errors and the last valid duration on invalid edits. Bind a separate CSS variable exclusively to shared tilt; preserve flight/flip timing, pause and reduced-motion behavior. Verify build and static separation of durations; user checks independent speeds across tabs.
Verification: production build/separation and git diff --check passed. Static inspection confirms only shared tilt uses --tilt-duration; flight, flip and depth retain --gallery-duration. Existing initial bundle warning remains (868.19 kB). User checks: tilt 1000 vs 10000 ms with fixed flight duration, linked inputs, invalid values, pause/resume and reduced motion.


**Smooth edges comparison plan:** Add a seventh tab (121-140) based on Level box orbit with isolated geometricPrecision SVG rendering and outline width 1.4 (bold 2). Reuse all paths, motion, controls and favorite selection to support direct comparison against 101-120; leave original tabs unchanged. Rendering hints cannot guarantee a browser-visible improvement. Verify production build and static tab/style isolation; user compares edges during tilt, depth and flip.
Verification: production build/separation and git diff --check passed. Static inspection confirms seventh group reuses all 20 level variants and smoothing selectors apply only to active tab 6. Bundle warning remains (868.76 kB). Pending user comparison: #121 versus #101 during tilt/flip, then favorites, controls and pause in the new tab.


**Remove Smooth edges:** User reports anti-aliasing is fine in Chrome and requests removing the comparison. Remove seventh group, tab, class binding and isolated rendering/outline overrides; restore six tabs and 120-entry copy. Retain the existing six collections and controls. Verify build, source removal and diff checks; user confirms refreshed navigation.


**Independent element tilt:** Move tilt angle and duration into Arrow and Box, each defaulting to ?10 degrees and 5000 ms. Validate separately and preserve last valid values. Separate SVG-part and orbit-layer wrappers retain flight/flip transforms and occlusion order. General retains animation duration. Build/static checks; user checks independent speeds, limits, zero, invalid values, pause and reduced motion across tabs.


**Separate travel and flip:** Remove General duration. Add independent validated Arrow travel and turn/flip full-cycle durations, default 5000 ms. Travel drives orbit path, depth and layer synchronization; flip uses its own clock. Box gets applicable animation duration. Group each element into bordered Tilt, Position and Animation fieldsets. Different flip/travel durations run independently and may change heading relative to travel. Verify build and static timing separation; user checks independent controls and grouping.


**Wider two-column controls:** Expand the desktop panel to 540?580 px, wrap Arrow/Box in equal columns, and retain full-width heading/pause above. Stack panel above previews below 1000 px gallery width; collapse settings to one column below 560 px. Preserve all bindings and subgroups. Validate production build and diff checks; user verifies desktop and narrow layouts.


**Orbit-only and regional speed:** Retain the 20 level-box variants as Orbit, remove all other data/render branches and unused keyframes. Replace independent flip clock with a shared smooth progress mapping, weighted toward crossing regions at 0/50% and end regions at 25/75%. Two equal settings preserve a 5000 ms loop by default (1250 each region). All path/depth/visibility/turn tracks share this mapping; turns occur only around outer ends. Remove Box animation controls. Retain offsets, independent tilt, favorites and responsive columns. Build/static geometry checks then user visual review.


**End Animation:** Finish at the orbit boundary after one additional complete circuit, then settle into the existing brand mark pose (centered arrow and box rotated -10 degrees). Preserve settings for Restart, disable edits while finishing/stopped, resume a paused loop to finish, skip motion under reduced motion, and cancel pending work on destruction. Validate production build and static checks; user verifies playback and final alignment.


**Screenshot defaults and ending duration:** Set Arrow tilt to 5 degrees / 3000 ms, Box tilt to 25 degrees / 7000 ms, crossing to 700 ms and outer ends to 500 ms; retain zero offsets and initial playback. Add linked end-settle range/text controls (500?20000 ms, default 500), using existing last-valid validation, independent of orbit timing and editable after stopping. Apply only to the final settle; reduced motion remains immediate. Verify build and static checks; user compares screenshot defaults and fast/slow endings.


**Faster ending minimum:** Lower only the final-settle slider and text validation minimum to 100 ms. Preserve its 500 ms default, 20000 ms maximum and other duration limits. Validate build/static checks; user compares 100 ms and 500 ms endings.


**Ending speed across all tracks:** Apply a shared playback-rate factor (normal orbit duration / requested ending duration) to orbit progress and both tilt tracks immediately on End Animation, preserving phase and timing ratios. Keep the extra orbit and icon settle, with settle duration also controlled by the ending setting. Restore playback rate 1 on restart or canceled ending. Build and static checks; user compares ending speeds and both tilts against normal playback.


**Collapsible controls:** Wrap each Arrow/Box fieldset in an independently expanded native details/summary disclosure. Keep controls mounted, preserve values and playback, and keep disclosure headings usable while controls are disabled during ending. Retain equal responsive columns and add keyboard focus styling. Verify build and diff; user checks mouse/keyboard collapse and retained values.


**Quicker final adjustment:** User confirmed the slider works, but the small final correction feels slow at 500 ms. Use one quarter of the ending orbit duration for both final corrections (125 ms at 500 ms), with ease-out so motion starts promptly and stops smoothly. Preserve orbit/tilt rates, restart and immediate reduced-motion settling. Validate production build and diff; user compares endings at 100, 500 and 1000 ms.
