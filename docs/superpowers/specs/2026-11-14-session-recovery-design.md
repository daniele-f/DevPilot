# Session recovery button

User requests a page button for the active-writer error and visible outcome; do not recover the real failed session during implementation.

Use Recover Codex session on failed runs reporting already has an active writer. Clicking explicitly starts a fresh conversation with saved story/notes/latest reply, bypassing the occupied thread. No lock deletion, process killing or auto-retry. Alternative of forcibly unlocking the existing conversation is unsafe without knowing its active writer. Preserve permissions and project-folder locks. Only record recovered once a turn starts successfully; otherwise show failure. Persist recovery status through page reload. Show the error and recovery result in Codex work, in both story and standalone views.

Checks use fixture sessions only. Backend regressions, build and diff checks; no browsers or frontend suites. Restart required to load backend changes.
