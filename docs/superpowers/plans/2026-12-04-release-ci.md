# Release CI implementation plan

The approved design is to check GitHub only after DevPilot publishes a release remotely, show CI progress next to the release, and create a bug card and start Codex in one click on failure.

1. Persist the GitHub repository and pending check alongside the release transaction. Add a restart-safe watcher for push runs matching the precise release SHA and branch. Stop at a result or bounded timeout. Use the existing workspace revision stream to refresh the UI.
2. Display waiting, running, passed, failed, and unavailable states in Releases. Link to the failed jobs and show their failing steps. Provide an explicit recheck for a GitHub rerun.
3. Use a project-authorized endpoint to create or reuse one repair card per release, fetch bounded diagnostic excerpts, and launch the existing isolated Codex workflow at the published commit. Keep the normal review and acceptance flow.
4. Verify with a fake GitHub API and the local Codex fixture. Cover local releases, unrelated runs, delayed discovery, terminal results, explicit reruns, duplicate clicks, and the repair worktree base. Build and verify without using a browser.
