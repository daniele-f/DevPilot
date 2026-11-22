# Shared loading animation

Import `BrandLoader` from `src/app/ui/brand-loader` in the standalone component that needs it, then render:

```html
<dp-brand-loader label="Loading project" />
```

Each instance plays independently and cleans up when removed. Its accessible status label defaults to Loading; provide a contextual label when useful. Motion preferences are respected automatically.

The fixed preset in `brand-loader-preset.ts` records the approved Orbit / 01 Original orbit settings: crossing 500 ms, outer end 700 ms (2400 ms full loop), arrow tilt ±5° / 3000 ms, box tilt ±25° / 7000 ms, ending 500 ms, zero offsets and angles, rear shrinking enabled and no path guide. Other variants and tuning controls have been removed.

To show the graceful ending when work completes, keep the instance mounted, call `endAnimation()` through a template reference or view query, and remove it when `(settled)` fires:

```html
<dp-brand-loader #loader label="Loading project" (settled)="showLoader.set(false)" />
```

`endAnimation()` returns a promise. The box settles over 500 ms; the remaining current orbit takes 375 ms, followed by 125 ms arrow settling. Reduced motion settles immediately. `togglePlayback()` pauses/resumes, or restarts once ended. The single preview under Loading animations provides these controls for review. Future loading states can reuse the same component; this change does not alter unrelated request lifecycles.

The sign-in form mounts the loader while a sign-in request is pending. Card workspace preparation mounts it for the full prepare request, including automatic preview startup, until the existing working lock is released. Errors and card changes clear the indicator. These request-bound indicators unmount immediately on completion so they do not delay navigation or re-enabling controls.
