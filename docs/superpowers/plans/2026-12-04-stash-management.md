# Stash Management Implementation Plan

Implement the approved scope for story #10000248. Use local Git and the existing authenticated local API. Keep Pop and Drop out of scope.

1. Add backend tests using a real repository with linked worktrees. Verify tracked-only stashing, opt-in untracked files, patch inspection, non-destructive apply, conflicts, and rejection of a stale or unrelated worktree.
2. Implement the repository stash API in `dev-server/git-stashes.mjs` and wire it through `dev-server/server.mjs`. Address stashes by immutable commit hash and validate worktree identity before mutation. Prevent stash mutations in previews and while the selected worktree has an active implementation run.
3. Add structured dirty-worktree information to merge failures. Reuse the stash operation from the story review panel and keep retry explicit. Verify the dirty-merge contract with backend tests.
4. Add a Stashes dialog to History using the shared modal and button styles. Reuse the tracked/untracked option in the merge flow. Run backend checks, the production build and diff checks. Leave frontend interaction for user review.
