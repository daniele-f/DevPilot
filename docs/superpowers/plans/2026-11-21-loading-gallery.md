# Loading animation gallery implementation plan

**Goal:** Compare 20 paper-plane loading animations inside DevPilot.

**Architecture:** A standalone Angular gallery rendered in the workspace, opened from the project header. Reuse the existing filled brand SVG path. Keep board state mounted while the gallery is open, and destroy gallery animations when leaving. Use the existing dark palette for consistent comparisons even in light theme.

**Scope:** The story authorizes implementation and leaves location to the implementer. A numbered, named grid with a temporary favorite and a pause control supports comparison without changing the app's actual loading indicators. No backend or persisted preference is needed.

**Tech stack:** Angular signals, SVG, CSS transform/opacity keyframes; no dependencies.

- [x] Add gallery template and styles with 20 distinct motions, static reduced-motion defaults, selection and pause controls.
- [x] Wire project header entry, back navigation and focus restoration; leave gallery when selecting projects, settings or a story.
- [x] Run production build and git diff checks. Frontend tests and visual verification remain user-owned.

**User checks:** Open Loading animations from a project, compare all 20, select a favorite, pause/resume, return to the board, and check narrow layouts and reduced-motion settings.

**Verification:** `npm.cmd run build` passed, including production separation verification. Initial bundle is 826.49 kB, above the 650 kB warning budget and below the 1 MB error budget. `git diff --check` passed. Static inspection confirmed 20 unique motion names, 20 matching keyframes, the original brand path, and motion opt-in via `prefers-reduced-motion: no-preference`. No frontend tests or browser checks were run.
