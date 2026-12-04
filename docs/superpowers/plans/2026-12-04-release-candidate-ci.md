# Release candidate CI

1. Start the existing GitHub CI workflow on a unique branch for the prepared commit. Persist its status, strictly matching the attempt branch, commit and workflow.
2. Block GitHub publication at the API unless the current candidate passed. Local-only and non-GitHub releases keep their current flow. Keep after-publish CI and its history separate.
3. Show Run CI, progress, failure details and the GitHub run in the release preview. Refreshes that create a different candidate require a new check.
4. Verify stale candidates, mismatched runs, failing and skipped jobs, and the publication guard with backend tests. Build the application for manual acceptance.
