# Shared loading animation

Add `BrandLoader` from `src/app/ui/brand-loader` to the consuming Angular component's `imports`. Render it while work is pending and give it a label that describes the action.

```html
<dp-brand-loader label="Starting preview" />
```

See **Feedback → Brand loader (Icon start)** in `/ui-showcase` for a live example using the shared defaults. Select **Stop animation** to play the ending and **Restart animation** to replay the loop. Use **Show arrow path** to see the red front and blue rear sections of the orbit. The guide is off by default and hides when the arrow docks.

The selected animation is 01 Icon start. Its arrow starts at the branding angle (-10 degrees), with its tip on the start of its orbit inside the box. The arrow retains perspective, tip-pivot flips and rear occlusion. The box swings from -25 to +25 degrees over 7000 ms around horizontal, without a base rotation. Crossing defaults to 500 ms, outer ends to 700 ms, total ending to 500 ms. The arrow shrinks as it moves behind the box. The arrow does not rock independently.

Each instance plays independently, respects reduced motion and cleans up on removal. The box and arrow outline use the theme’s primary color (`--accent`), and the arrow fill uses the icon’s foreground (`--accent-ink`). Configure an instance with a complete `BrandLoaderSettings` object using `[settings]`, starting from a copy of `BRAND_LOADER_PRESET` from `src/app/ui/brand-loader-preset`.

togglePlayback() pauses/resumes or restarts an ended animation. endAnimation() returns a promise and emits settled when both elements stop. The box settles at 350 degrees (-10 degrees) over the full selected duration. The arrow finishes only its remaining orbit in the first 75%, then settles during the final 25%. Reduced motion settles immediately. For graceful removal, keep the instance mounted while ending and remove it when (settled) fires.

For request-bound feedback, import `BrandLoadingStatus` from `src/app/ui/brand-loading-status` and keep it mounted across the result handoff. Bind its phase to `pending` during the wait, `success` once the result is available, and `idle` on failure or cancellation. Pass a context key when a view is reused for another card or project. The shared ending runs alongside the result and removes itself. Reduced motion removes the loader immediately. Keep navigation, results, and control locks tied to the request rather than loader events.

```html
<dp-brand-loading-status label="Rewriting description" size="compact" [phase]="rewritePhase()" />
```

The app uses the request-bound loader for authentication, card preview and integration actions, Codex startup, title and text suggestions, and initial activity details. Rewrite with AI uses the half-size `compact` variant, which is also available directly on `dp-brand-loader`. Board and list skeletons provide feedback during project opening and switching. Existing activity details stay visible during refreshes.
