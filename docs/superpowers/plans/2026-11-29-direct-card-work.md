# Direct card work implementation plan

Let users choose **Project folder (direct)** before the first implementation run on a card. Default to **Isolated worktree**. Keep the chosen workspace for follow-ups and preserve existing card worktrees. Direct work uses the current project checkout and regular review handoff.

1. Add a local API regression test in `dev-server/codex-runs.test.mjs` for direct starts, continuation after restart, and overlap in the same folder. Verify the test fails before adding support.
2. Add a nullable `workspace_mode` to `codex_runs`. Validate the launch choice, carry it through later runs, and start direct implementation in the configured folder. Block overlapping direct implementation and worktree merges into that folder while a direct run is active.
3. Send the choice through the existing Codex run client. Use one native workspace picker definition for card launch controls and the UI showcase. Show the selected mode on direct-work cards and retain the existing worktree actions on isolated cards.
4. Run the local backend suite, production build, and diff checks. Leave a card note and hand off visual acceptance testing to the user in Ready for Review.

## Follow-up for merged cards

1. Add an API regression test for reopening a merged card and continuing directly. Cover rejection before merge, preservation of the old checkout, and direct continuation after restart.
2. Accept the explicit switch only after merge. Keep the previous worktree on disk and in Git history, and remove it from the active card workspace once direct work starts.
3. Reuse the picker on reopened cards with a merged worktree. Keep the worktree default until the user chooses direct work and starts implementation.
