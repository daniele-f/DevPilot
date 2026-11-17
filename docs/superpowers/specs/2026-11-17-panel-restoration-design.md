# Panel restoration

Approved scope for DP #10000078: restore the selected project and open story,
Settings section, Connections, activity, and keyboard-shortcut panels after reload
on this device, separately per account. Closing panels clears their saved state.
Explicit story and Settings links take priority. Unavailable projects or stories
fall back to the board. Unsaved forms and confirmation dialogs stay closed.

Use a small validated localStorage snapshot containing identifiers and open flags,
never form values. Restore after authenticated workspace loading, checking account
identity after asynchronous work. Gate persistence until restoration finishes so
initial empty state cannot overwrite the snapshot. Storage failures are harmless.

Alternatives: server-side viewing history already supports reopening a story, but
does not describe currently open panels or device-local state. URL-only state
would change navigation and sharing behavior beyond this request. Local storage
fits the approved device-local scope and existing preference storage.

Frontend tests and visual acceptance belong to the user. Builds and static checks
are permitted.

Follow-up scope: also remember the selected Board, List, or Archive option. Save
the existing view and archive flag alongside panels, reset them on account change,
and restore them after project/content validation. Explicit links continue to take
priority. Older snapshots default to Board and retain their saved panels.
