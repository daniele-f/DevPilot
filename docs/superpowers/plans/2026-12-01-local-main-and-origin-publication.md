# Local main and origin publication implementation plan

1. Update the managed approval tests to require the exact reviewed commit on local main. Check stale reviews, checkout protection, recovery, and legacy accepted history.
2. Use the existing Git checkout and receipt machinery to advance local main on approval. Keep source-targeted forks and projects without a main branch on their existing paths.
3. Use a disposable bare remote to verify that approval leaves origin alone, publication sends the exact preview, and a remote change invalidates the preview.
4. Pin the origin push destination and remote main tip in the release draft. Publish only a fast-forward of that reviewed tip. Recover interrupted publication from the local and remote Git results, and preserve local release support for repositories without origin.
5. Run the backend suite and record user review steps on the card.
