# Story Changed Files Implementation Plan

**Goal** — Show the repository-relative paths changed by a story in its overview.

1. Add backend tests with real Git worktrees. Cover live committed, staged, unstaged, and untracked paths, inherited fork edits, and saved review and acceptance comparisons.
2. Read paths from the saved Git range for prepared and accepted stories and from the isolated worktree for active stories. Return an unavailable state if no story-specific comparison exists. Expose this through an authenticated story endpoint.
3. Use the existing story disclosure to load paths on demand in the overview and showcase a sample. Present full paths and distinguish empty, unavailable, and error states.
4. Run backend checks and the application build. Leave browser and interaction checks to the story reviewer.
