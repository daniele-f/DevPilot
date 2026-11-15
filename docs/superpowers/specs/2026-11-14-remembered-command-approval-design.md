# Remembered Codex command approval

DP #10000033

## Intent and agreed scope

Add an always-approve choice to command approval requests. The user selected exact command matching in the same working folder and project, persisted across future runs and API restarts.

## Approaches

- Exact command, folder and project, persisted: selected by the user. Avoids granting permission to different arguments or commands.
- Command prefix, persisted: rejected because it also covers different arguments.
- Exact command, current run only: rejected because it does not carry approval into future runs.

## Behavior

The command approval panel retains Approve once and Decline and adds Always approve this command. Supporting text explains that this remembers the exact command for this folder and project across runs and restarts.

The backend validates that the pending request is a command execution approval with nonempty command and working-folder strings before accepting the new choice. It stores the rule in the local SQLite database, scoped to the approving user, project, requested working folder and complete command string. Matching is exact, including command arguments and whitespace; there is no prefix matching, shell parsing or folder-path normalization. These conservative matching details are implementation choices.

The current request receives the normal accept response. Later matching command execution approval requests receive accept automatically and produce a short Codex-authored story note explaining that remembered approval was used. Approve once and Decline do not save a rule.

File-change requests and requests missing command or folder information remain manual. Requests with separate network or filesystem permission context remain manual, so a saved command does not silently grant an additional permission. No global Codex CLI policy is changed. Rule management and revocation UI are outside this story's scope.

## Implementation and verification

Add a local SQLite migration, backend validation and lookup, and the panel choice with its response type. Preserve existing workspace changes.

Backend tests will cover saving and reuse on another story, restart persistence, isolation by user/project/folder/command, unsupported permission requests, and unchanged approve-once/decline behavior. Run the backend suite and production build/static checks. The user owns frontend tests and visual acceptance; no browser verification will be performed.

## User acceptance

Choose Always approve this command, trigger the same command again in the same folder/project, and confirm that it continues automatically, including after restarting DevPilot. Confirm that a different command or folder still prompts and that Approve once and Decline still work.
