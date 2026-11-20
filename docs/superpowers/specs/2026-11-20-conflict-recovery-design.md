# Conflict recovery

Approved in chat: add an explicit **Resolve conflicts with Codex** action after a managed card preparation encounters merge conflicts. Preserve unfinished edits automatically before starting recovery. Use the current story context to combine compatible changes, stage the result, run permitted checks, and retry preparation. Questions about incompatible requirements and failed checks return to the user. Frontend interaction, retesting, and final merge approval remain with the user.

## Approaches

Git already merges non-overlapping changes. Always choosing one branch would discard valid changes. The approved approach uses Codex recovery on request; project-wide automatic recovery is deferred.

## Behavior

Expose conflict availability in card workspace state. Recovery validates ownership, the managed worktree, no active run, and actual unmerged paths. Before launching, save changed and untracked files, the Git index and merge metadata outside the worktree, with a manifest including HEAD and MERGE_HEAD. A failed backup prevents recovery.

Start an implementation run with a dedicated recovery instruction and the backup path. Do not consume unfinished follow-up text. Codex must preserve both branches' compatible behavior, leave a short note, stage resolutions and run permitted static/build/backend checks. It must request input for ambiguity or failed checks. Successful review triggers one server-side preparation retry only after the agent exits, provided there are no unresolved or unstaged tracked changes and this is still the latest run. Never merge or mark Done.

Use existing permissions, polling, run stop/recovery behavior and preview startup. No browser or frontend test automation.
