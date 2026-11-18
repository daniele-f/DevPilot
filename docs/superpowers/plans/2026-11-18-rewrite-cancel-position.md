# Rewrite cancellation and positioning

**Scope:** Implement the three user-requested corrections to the existing rewrite bubble. Cancel stops the dedicated Codex process and enables another request; the popup stays outside the source textarea and follows panel scrolling.

**Follow-up:** Anchor the side popup by its bottom-right corner. Forward wheel gestures from the entire bubble through the existing panel wheel handler, forcing panel scrolling for both overlay and inline popups, while retaining browser zoom and horizontal-gesture handling. Suppress native bubbling after handling to avoid double scrolling. Verify with a production build and static checks; frontend interaction remains the user's check.

**Outside-click follow-up:** Capture outside pointer/mouse/click events at the document before underlying panel controls receive them. Cancel through the existing generation-stop path, consume the remainder of the dismissing gesture after the bubble disappears, and remove listeners on component destruction. Apply to both side and inline popups without intercepting wheel events. Verify build/static checks; user checks outside clicks on the backdrop, panel controls and other fields, both during and after generation.

**Approach:** Pass an AbortSignal through the existing local client. Abort on Cancel/destroy and on HTTP disconnect; interrupt the turn, close the server RPC and release its per-user lock. An identified cancellation endpoint acknowledges process cleanup before the UI enables retry, including cancellation that arrives before the original request. Use a button-anchored CDK overlay offset to the card's left edge when there is room, with an in-flow bubble below the field otherwise. Register the panel as a CDK scroll container.

- [x] Add failing backend abort/pre-abort/immediate-retry tests, then implement cancellation and HTTP disconnect handling.
- [x] Wire frontend AbortController with stale-finally protection. Implement card-side positioning, responsive in-flow fallback and scroll registration.
- [x] Run targeted backend checks, build and static diff review. Leave frontend/browser verification to the user.

## Verification and review
- Full backend suite: 123 checks passed before the final queued-cancellation regression was added. Updated rewrite regression suite: 16 checks pass, including real subprocess exit before cancellation acknowledgement and immediate retry.
- Production build and production separation pass. Initial bundle warning remains: 716.68 kB versus 650 kB budget.
- Independent review found no blocking issue; its queued-cancellation race was reproduced with a failing regression test and fixed by rechecking cancellation after waiting for previous cleanup.
- Frontend suites, live AI calls and browser/visual checks were not run. User checks: Cancel during loading then immediately rewrite again; source text unchanged; popup beside the card and tracking the button on scroll; below-field fallback in narrow/fullscreen layouts; Replace/save and Escape keyboard behavior.
