# Project History Implementation Plan

Add the approved History view to card #10000166 with one scroll area for the graph and commit rows.

- Extend `src/app/ui/board-controls.ts` with a local-only History option. In `src/app/app.ts` and `src/app/app.html`, load Git history on entry and refresh, cancel stale requests, and retain the last Board or List choice across projects.
- In `src/app/ui/git-graph.ts`, put each commit and its graph segment in the same row. Give the base branch an accent, use one selection control per commit, and route known card labels to the existing story panel. Retain the checkout states and the history limit. Remove the dock styles from `src/styles.css` and demonstrate the same History view in `/ui-showcase`.
- Run the existing local Git Graph backend test, the production build, and `git diff --check`. Leave visual and keyboard acceptance to the user and hand off on card #10000166.

## Date and time follow-up

- Add browser-local date and clock choices under Settings → Appearance. Derive formatting patterns in `SettingsPreferences` so all timestamp consumers react to the same values.
- Place the History timestamp before its subject. Apply the shared formats to card dates, notes and quote headers, activity, connection timestamps, and Codex limits. Preserve machine-readable timestamp values.
- Build the production app, check for remaining hard-coded display formats, and record the review steps on the card.

## Older commits

- Fetch 100 commits per request. Continue against the same branch tips and ask for a refresh if those tips change between pages.
- Append older commits to the existing History list so the graph stays continuous and the scroll position is preserved. Keep loaded commits visible if the request fails.
- Verify page boundaries, the end of history, and changed branch tips with the local Git History backend test.

## IntelliJ Git Log layout

1. Expose local refs, author metadata, log filters, and selected-commit file changes from Git.
2. Render a searchable branch tree, compact colored log, and commit inspector in the shared History component.
3. Check the backend and build, then hand off visual review.

## DevPilot History styling

1. Give the commit list the full workspace width, with optional branch browsing and filters.
2. Use workspace search, button, panel, and selection styles. Show commit details on selection and preserve graph geometry and colors.
3. Build and hand off visual review.

## History2n

1. Add a second local History tab and restore the selected layout on refresh.
2. Apply the compact three-pane layout to the shared graph and showcase.
3. Verify with the production build.

## History side panels

Rename the reference tab to History2 and migrate its saved selection. In History, remove the filter toolbar, place the branch and inspector panels behind narrow side controls, and keep every commit row on one line with a compact timestamp.

## Retire History2

Remove the reference tab and its alternate layout from the workspace and showcase. Restore saved reference-tab selections to History.

## File diffs

Read the committed patch for a single changed path using the same parent comparison as Changed files. Open it on demand in a wide panel over History. Keep the underlying views mounted and return focus to the file on dismissal. Verify root and merge patches through the local API.
