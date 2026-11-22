# Activity Tooltips Implementation Plan

**Goal:** Implement the approved brainstorm for story #10000153.

**Architecture:** Keep the existing CDK overlay and its hover bridge, focus handling and dismissal. Make the tooltip component an inline question-mark trigger, rendered only for activities with useful details; keep the timeline text and timestamp outside it.

**Tech Stack:** Angular, CDK overlay, existing theme tokens.

**Spec:** Approved brainstorm supplied with story #10000153: omit preview start/stop/ready, creation, assignment, status, archive/restore and type tooltips. Preserve content/checklist changes, deleted notes and preview failures.

## Constraints and review focus

- No browser use or frontend test execution; the user verifies interactions and appearance.
- Preserve selectable detail text, hover travel, keyboard focus, close button and Escape.
- No trigger on timestamps, preview links or activity sentences.
- Question mark uses the primary accent and a dotted underline on hover.

## Implementation

- [x] Update `src/app/ui/activity-tooltip.ts` to render an accessible inline button and gate it by activity kind/field. Anchor the existing overlay to the button.
- [x] Update `src/app/ui/item-panel.ts` to render the trigger after the activity sentence, keeping metadata outside the component.
- [x] Run the production build and `git diff --check`; review the diff against every approved requirement.
- [x] Hand off user checks for excluded events, question-mark appearance, pointer/focus isolation, hover travel and dismissal.

Frontend test execution is intentionally omitted under project instructions. No backend behavior changes are involved.

## Verification record

Production build and production-separation verification passed. The build reports the initial bundle budget warning (814.92 kB versus 650 kB) and missing local Supabase configuration. `git diff --check` passed. The sandbox initially blocked Angular filesystem resolution; the build passed with elevated filesystem access.

Reviewed the tooltip guidance against the change: retain the established CDK positioning and browser-compatible hover/focus fallback rather than introducing native interest invokers or new polyfills. Existing hover travel, selectable text and Escape/close handling remain in place. Interaction and appearance require user testing.
