# Story Changed Files Implementation Plan

**Goal** — Open a story’s changed files and diffs from the rightmost workspace tab.

1. Add backend tests with real Git worktrees. Cover live committed, staged, unstaged, and untracked paths, inherited fork edits, and saved review and acceptance comparisons.
2. Read paths from the saved Git range for prepared and accepted stories and from the isolated worktree for active stories. Return an unavailable state if no story-specific comparison exists. Expose this through an authenticated story endpoint.
3. Use real Git fixtures to verify file statuses and patches for active, prepared, and accepted stories, including untracked files and literal paths. Add on-demand patch loading to the authenticated story endpoint.
4. Extract the existing commit tree and diff dialog into a shared component. Mount it in History, the rightmost story workspace view, and the showcase. Preserve the empty, unavailable, and error states.
5. Run backend checks and the application build. Leave browser and interaction checks to the story reviewer.

## Design refinement

Give the story view and showcase the same page header and status layout. Add a roomy shared tree variant with aligned folder counts, visible file actions, and bounded nesting. Preserve History’s compact variant and the shared diff viewer. Verify the production build and leave viewport and keyboard checks to the reviewer.

## Inline story review

Keep the story tree on the left and render the shared diff content in a persistent right pane. Select the first file on entry, keep History’s modal behavior, and stack the story panes in narrow containers. Verify the production build and leave interaction checks to the reviewer.
