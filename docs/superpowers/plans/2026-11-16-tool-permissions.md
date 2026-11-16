# Tool Permissions Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Persist card/project tool auto-approval and expose their precedence in Settings and card controls.

**Architecture:** Dedicated local SQLite preference tables and authenticated GET/PUT permission routes. Evaluate effective project-or-card permission for each supported request, including pending requests when enabled. Expose saved/effective/project states to Angular.

**Tech Stack:** Node, SQLite, Angular, TypeScript.

**Spec:** `docs/superpowers/specs/2026-11-16-tool-permissions-design.md`

## Global Constraints

- No browsers or frontend test suites. Run backend tests and production build.
- Do not alter questions, proposals, merges, sandbox policy or remembered grants.
- Project setting forces card controls on and disabled, preserving saved card choices.
- Work in the supplied isolated story worktree; no merge or publishing.

## Review Focus

- Missing preferences default off, including newly created cards.
- Settings changes during active runs affect pending requests without answering questions.
- Other users/projects cannot read or mutate a preference.
- Project precedence is enforced by the API, including stale clients.
- Unknown request methods and unavailable accept decisions are never auto-approved.

## Task 1: Persistence and approval dispatch

Files: `dev-server/migrations/030_tool_permissions.sql`, `dev-server/codex-runs.mjs`, `dev-server/server.mjs`, `dev-server/codex-runs.test.mjs`.

Interfaces: `projectPermissions(userId, projectId, value?)` returns `{auto_approve:boolean}`; `cardPermissions(userId,itemId,value?)` returns `{auto_approve:boolean, project_auto_approve:boolean,effective_auto_approve:boolean}`. PUT values contain a strictly boolean `auto_approve`.

- [x] Add backend tests for persistence, precedence, authorization, validation, active/pending approvals, questions and unsupported requests. Initial route tests failed with 404 before implementation.
- [x] Add preference migration, routes and methods; accept supported approvals with notes and preserve existing request handling.
- [x] Run Codex-run tests as part of `node --test dev-server/*.test.mjs`: all passed.

## Task 2: Card and Settings controls

Files: `src/app/core/codex-runs.ts`, `src/app/ui/codex-run-panel.ts`, `src/app/ui/project-tool-permissions.ts`, `src/app/app.ts`, `src/app/app.html`.

- [x] Add typed optional permission methods to the Codex client, implemented by LocalCodexRuns.
- [x] Add persistent card checkbox, effective state and project lock explanation; refresh with existing polling.
- [x] Add project Tool permissions control; save project preference independently of folder setup. Placement updated in Task 3 following user feedback.
- [x] Run backend suite, production build and diff checks. Review changes for request boundaries and stale UI responses. Leave visual criteria for user testing.

## Execution record

Existing isolated story worktree verified; initially clean. Initial placement used the rename-project dialog because the improved Settings page was not yet merged. Task 3 supersedes that placement. Execute inline under project authorization, without another approval gate.

Verification: 93/93 backend tests passed; `npm.cmd run build` passed, including production separation checks; `git diff --check` passed. The build required approved execution outside the sandbox because Angular could not traverse parent directories inside it. No browsers or frontend test suites were run.

Test fixture corrections: persistence storage lives outside the shared test Git repository to avoid invalidating merge cleanliness checks, and cleanup runs after server shutdown so SQLite files are closed first. Checkbox handlers restore their saved state until the API confirms a change, including on request failure.

Final review found and resolved one audit issue: automatic grants during Brainstorm now bypass discussion routing and always create card notes. The new Brainstorm regression failed before that correction, then all 36 Codex backend tests passed after it. Independent review found no further issues. UI build remains unchanged by this backend-only correction.

## Task 3: Move the project control to the merged Settings page

User feedback: the card option is fine; use the newly merged improved Settings page and add a new subtitle there.

Files: `src/app/ui/settings-page.ts`, `src/app/ui/project-tool-permissions.ts`, `src/app/app.ts`, `src/app/app.html`.

- [x] Preserve completed implementation in a local commit and merge `main` into this story branch; no merge into `main` or publishing.
- [x] Add Tool permissions as a Settings section and navigation link; show selected project and local/no-project notices.
- [x] Extend the existing scroll tracking to highlight all three Settings sections.
- [x] Move the existing project control out of the rename dialog, restore the dialog's rename labels, and keep the card option unchanged.
- [x] Build the merged application and check the diff; leave section navigation, layout and interaction testing to the user. No frontend suite.

Follow-up verification: production build and separation checks passed; initial bundle is 651.36 kB, producing a warning against the 650 kB budget. Section tracking uses ES2022-compatible array methods. `git diff --check` passed and independent review found no issues. Backend and card-control behavior were unchanged by this relocation, so frontend suites and repeated backend tests were not run.

## Task 4: Link the project-lock message to Settings

User requested a normal inline hyperlink to the correct Settings location and clearer wording.

- [x] Reword the lock explanation and link to `?settings-project=<card project>#settings-tool-permissions`.
- [x] Route primary clicks through the item panel's existing unsaved-change confirmation; emit project-scoped navigation after confirmation.
- [x] Open the project Settings section after deferred rendering, scroll to it and focus its heading; handle copied/new-tab links after authenticated workspace loading.
- [x] Build and review the change; no browsers or frontend test suites. User verifies click/keyboard activation, copied links and unsaved-edit cancellation.

Link follow-up verification: production build and separation checks passed; initial bundle warning is now 2.31 kB above the 650 kB budget. `git diff --check` passed. Independent review found no issues with native modified-click behavior, unsaved-change handling, deferred section focus or account/project selection guards. Backend behavior is unchanged.
