# Local API restart implementation plan

Detect committed backend changes in the development checkout on local `main`. Ignore frontend-only commits and wait for a clean backend checkout before loading new code.

1. Extend the backend lifecycle test to commit a backend change during a real Codex run and verify the API stays up until the run ends. Check that the replacement serves the same workspace and login.
2. Let the development launcher request a restart over private child-process IPC. Have the API decline while work is active and stop accepting new requests before shutting down.
3. Relaunch the API on the same port, retain Angular, and keep the existing manual shutdown. Verify the lifecycle and backend regression suites.
