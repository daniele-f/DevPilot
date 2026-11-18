# Input AI rewrite bubble implementation plan

**Goal:** Implement the user's revised design: a small AI symbol inside the bottom-left of supported fields, opening a loading bubble with generated text, Replace and Cancel.

**Architecture:** Project each existing textarea and shortcut hint into the reusable rewrite component. Anchor a CDK connected overlay to its sparkle button, with keyboard focus handling, a loading spinner, bounded text, errors and actions. Retain existing Codex endpoint and save flows.

**Constraints:** No browsers or frontend suites. Retain backend access checks, limits and preview execution restrictions. Show the control in previews with an explanation. Cancel dismisses pending work without late responses reopening the bubble. Keep normal field shortcuts and stale-draft protection.

## Tasks
- [x] Replace the inline suggestion control with a projected-field wrapper and accessible overlay bubble. Handle cancellation, Escape and stale results.
- [x] Move wrappers inside all supported fields, reserve bottom padding and retain collapsed-description styling. Add a sparkle to the existing icon set.
- [x] Run production build, static diff checking and targeted backend regression checks. Review and hand off interaction/visual checks.

## Verification
- Production build and production separation check pass. Initial bundle warning: 711.11 kB exceeds the 650 kB warning budget.
- All nine rewrite-specific backend tests pass, including continued preview execution blocking. No backend implementation changed in this follow-up.
- Independent static review found no actionable defects; `git diff --check` passes.
- No frontend suites, browser interaction, visual checks or live AI requests were run. User checks: sparkle placement in each supported field (edit title first), loading bubble, Replace/Cancel, cancellation during loading, normal field keyboard shortcuts and mobile positioning. Actual generation still requires the main workspace; preview controls explain this existing restriction.
