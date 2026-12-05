# Connect Codex to local DevPilot

This flow works with Codex on the same computer as DevPilot. Accounts, projects and OAuth credentials use local SQLite only. It does not contact Supabase. Public plugins and hosted ChatGPT connections are outside this slice.

1. Run **start-dev.bat** and keep its window open. If an older instance is running, stop it with Ctrl+C first.
2. Open your project and click **Connect AI → Copy server URL**.
3. In Codex, open **Settings → MCP servers → Add server**. Choose **Streamable HTTP**, name it **DevPilot**, and paste the URL. Leave bearer-token and header fields empty.
4. Save the server, then click **Authenticate**. If Codex requests a restart, restart it first.
5. In the browser, sign into the local workspace with **dev / dev**. Select your project, choose **Read only** or **Read and edit items**, then click **Authorize connection**.
6. Return to Codex and start a new chat. Ask: **“Use DevPilot to show the connected project and its backlog.”**

No manual configuration-file editing or token copying is needed. The normal URL is `http://127.0.0.1:4202/mcp`. Keep this local server private; it is not a hosted endpoint.

## Start work from a story

Local DevPilot can also start Codex itself. This is separate from the MCP connection above; assigning the next actor alone still does not start a run.

1. Install Codex on the computer running DevPilot and sign in with ChatGPT. On Windows, DevPilot automatically discovers the registered Codex desktop app when Codex is missing from the launcher's PATH. The CLI is also supported (`codex login`), including its official npm command shim. DevPilot uses that sign-in; this integration does not set up an API key. To choose a specific installation, set `DEVPILOT_CODEX_BIN` to the full path of its executable before starting DevPilot.
2. Restart DevPilot after updating the local API. Select your project and open **Connect AI → Run Codex from DevPilot**, enter the absolute local project-folder path and click **Save Codex connection**. This folder is shared by all stories in that project.
3. Save unfinished story edits and post unfinished notes, then click **Work on this story**. Codex receives the saved story, acceptance checklist and notes, and runs in that folder with workspace-write sandboxing and approval requests enabled.
4. Watch the story's notes for progress. Answer questions and approve once or decline proposed commands/file changes in **Codex work**. Eligible commands also offer **Always approve this command**: the exact command (including arguments and whitespace) is remembered for your account, project and displayed working folder across runs and restarts. Different commands, folders and projects still prompt. File changes and additional network/filesystem permissions remain manual. Replies, remembered decisions and automatic approvals are recorded on the story. Unsupported or secret-input requests are not approved automatically.
5. Use **Stop Codex work** to stop an active run. Partial file changes remain available for review. After a question or an interruption, add a follow-up and choose **Continue work on this story** to resume its saved Codex conversation.

Completed work moves to **Ready for Review**, assigned to **Me**, with testing steps. Codex never marks it Done. Questions, failures and interrupted runs also return the next action to you. API restarts clear pending approvals; continue the story to resume its conversation. Only one run can use the same project or configured folder at a time. Changing folders starts a fresh conversation.

When Codex needs your attention, questions can show suggested answers: selecting one fills the reply box so you can edit it before **Send reply**. A concrete proposal shows **Approve proposal**; a required action shows **I've done this. Retry**, which asks Codex to recheck the blocker. Both shortcuts include any text you have entered. You can always send your own reply instead. Command/file permissions still use **Approve once** and **Decline**. Older saved responses have a free-text reply only until Codex produces a new response; DevPilot does not guess whether an old message requests approval.

Finished questions explicitly carry an answer type: **yes_no** shows compact Yes/No buttons, **multiple_choice** shows Codex's suggested answers, and **free_text** shows just the reply box. The UI does not detect question types from wording or answer labels. Saved questions without a type use free text until the next Codex response.

New replies appear in the story as your own notes, without a work-folder announcement or a follow-up prefix. Approval and retry buttons record a short decision plus any text you entered. Codex's question notes include the offered answers so the conversation remains understandable after replying. Existing historical notes are preserved.

Keep DevPilot and its local API running while work is active. Run history, thread IDs and notes persist in SQLite; the stdio agent process does not survive API shutdown. A missing CLI, missing ChatGPT sign-in or App Server startup failure appears as a failed run on the story. Browser interaction and frontend tests remain the user's responsibility.

The launcher reloads committed backend changes on local `main` once the API is idle. It waits for active Codex runs and card previews to finish. To apply uncommitted backend edits or work on another branch, wait for the run to finish and restart the launcher manually. Frontend changes reload automatically.

If a failed run reports **already has an active writer**, choose **Recover Codex session** in the story's Codex work section. This starts a fresh conversation using the saved story, notes and previous reply; it does not unlock or stop another conversation. Recovery runs only when you press the button. The page reports recovery progress and confirms success once Codex accepts a new turn, or shows the error if it cannot start. A later work failure is still shown separately from session recovery.

Protocol reference: [Codex App Server](https://learn.chatgpt.com/docs/app-server).

With edit access, try **“Add an idea titled ‘Filter the board by type’, medium priority”**, then **“Move that idea to To Do and add a note explaining the goal.”** Click **Refresh items** beside the DevPilot board search to see changes made by Codex.

## Project access

| Permission | Tools |
| --- | --- |
| Read only | `get_project`, `list_items`, `get_item` |
| Read and edit | Read tools plus `create_item`, `update_item`, `add_note` |

Each authorization accesses exactly one project. Other projects' item IDs are rejected. No arbitrary SQL or project deletion is exposed. Lists are paginated; item details include the latest 20 notes and a total note count.

Item tools also support `next_actor` (`user`, `codex`, or `null`), `next_action`, and `acceptance_criteria` (an array of `{text, completed}`). Replace the checklist array when editing it; omitted update fields are preserved. The existing `testing` status key displays as **Ready for Review**. Record a concrete handoff action and leave the next actor as `user` when asking for acceptance. Never mark Done until the user has tested and explicitly approved the result. A completed checklist or passing automated tests alone is not approval. Restart the MCP connection or start a new chat if a client still shows the older tool schemas.

The browser asks for credentials before showing project names. Authorization uses S256 PKCE and a single-use, short-lived code. Access tokens expire after one hour; refresh tokens rotate and expire after 30 days. Token hashes and client registrations persist in SQLite. Detecting reuse of a consumed refresh token revokes that connection and requires fresh authentication.

## Manage and revoke

Open **Connect AI → Refresh connections** after authenticating. The list shows authorizations for the currently selected project, permissions and last request time. **Not used yet** means no authenticated MCP request has reached the project.

**Revoke** immediately denies subsequent MCP operations and refreshes. Deleting a project removes its grants too. Restarting the API preserves authorized connections and valid browser API sessions, but clears unfinished OAuth sign-in flows. Local browser logins expire after eight hours or explicit sign-out.

Existing manually configured bearer-token connections continue working. To switch, remove the old server or its Authorization header through Codex's MCP settings, add the URL with no headers, and authenticate. Revoke the old connection after confirming the new one works. A bearer header can bypass the OAuth prompt, so do not retain it on the OAuth server entry.

## Troubleshooting

- **No Authenticate option:** save a Streamable HTTP entry without bearer headers, then restart its server or Codex. The CLI alternative is `codex mcp login <server-name>` for an already-added server.
- **Connection refused:** keep `start-dev.bat` running.
- **Expired sign-in or interrupted restart:** start authentication again in Codex. Unfinished forms and codes are intentionally temporary.
- **No projects:** create one in DevPilot, then authenticate again.
- **Tools missing in an existing chat:** start a new chat after authenticating. Read-only grants intentionally expose three tools.
- **Changes not visible:** click **Refresh items**. The board does not continuously poll for external updates.
- **Not used yet:** ask Codex to list the backlog, then refresh the project connections list.

References: [Codex MCP setup](https://learn.chatgpt.com/docs/extend/mcp), [MCP OAuth authentication](https://developers.openai.com/plugins/build/auth).

### Shared Acceptance checklist in local Codex runs

Once implementation scope is clear, Codex sends a structured commentary update containing the full observable checklist. At handoff it returns the revised checklist with verification evidence. DevPilot saves criteria as the existing `{text, completed}` entries and records evidence in Codex-authored notes. New checked entries without evidence and malformed updates are rejected. Checklist updates never mark a card Done.

Codex preserves relevant existing criteria and checks, revises outdated scope, and leaves frontend interaction and visual checks for the user. If the checklist changes during a run, DevPilot preserves that edit and skips the stale Codex replacement, with a note to reconcile on the next run. Brainstorm responses do not write checklist updates. Existing runs without checklist output remain compatible. Restart the local server to load this run protocol.

### Concurrent card workspaces and previews

Set the project folder to a Git repository root with an existing commit and a checked-out branch. Implementation creates a persistent branch and worktree for each card under `.local/devpilot-worktrees/`; Git excludes that directory locally. Worktrees start from committed HEAD, so uncommitted changes in the main folder are preserved but are not copied into cards. Brainstorming stays read-only in the configured folder. Multiple cards can work at once, while a card can have only one active run. Resuming reuses its folder and conversation. Existing conversations that used the main folder start a fresh session when first moved into isolation; their saved notes and discussions remain context.

Use **Start preview**, **Open preview** and **Stop preview** on a card. Previews have independent addresses and private dependencies. The first start installs npm dependencies; changed dependency files trigger a fresh installation. Projects need a `package.json` with a `dev` or `start` script accepting `--host` and `--port`, and must ignore `node_modules` in Git. DevPilot previews use a worktree-specific API, session cookie and separate snapshot of the local database. Sign into each preview separately. Preview test data stays in that snapshot; restarting a preview makes a fresh snapshot. Preview processes stop when the API shuts down or disconnects. Generic project scripts are responsible for passing the assigned address through to any servers they launch.

After Codex hands work to Ready for Review, use **Prepare for testing**. Commit or stash main-folder changes first. Preparation brings local `main` into the card worktree. Resolve and stage any conflicts there, prepare again, and test the resulting commit. Choose **I tested this version. Approve merge** to advance local `main` to that exact commit and mark the story Done. Changes to the tested commit or its base require fresh preparation and testing. If a fork targets its source story, approval updates that source branch.

Use **Prepare release** to review a candidate containing the Done stories. For a GitHub origin, **Run CI** pushes the exact candidate to a temporary `devpilot-ci/*` branch, without moving `main` or creating a release. The candidate must contain `.github/workflows/ci.yml` configured to run on pushes to those branches. Its jobs must pass before **Publish** is enabled. A refreshed candidate needs a new check, even if the intended release version is unchanged. DevPilot attempts to remove the temporary branch when a candidate is replaced, canceled, or published.

With an `origin` remote configured, **Publish** pushes the reviewed commit to `origin/main` and records the release. If `origin/main` changes after preparation, fetch and reconcile the branch, then prepare and review a new candidate. Repositories without `origin` publish locally.

New releases published to GitHub show an Actions icon next to their version. DevPilot checks push workflows for that exact branch and commit, and stops when the run finishes or no run appears. For private repositories, sign in with GitHub CLI (`gh auth login --hostname github.com`) using an account that can read the repository's Actions runs. Public repositories can also be checked without signing in, subject to GitHub's lower anonymous API limit.

Select the red cross and **Fix with Codex** to open a linked bug card and start work from the release commit. Review and accept any proposed fix through the normal card flow. The repair does not push, merge, or rerun GitHub Actions automatically. If you rerun the original job on GitHub, choose **Check GitHub again** to watch the new attempt.

Alternatively, choose **Leave branch for manual merge** and use the displayed branch and path with your Git tools. **Use DevPilot-managed merge** returns to the preparation/testing flow. Branches and worktrees are retained for inspection; this version does not automatically remove them.
