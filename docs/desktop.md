# DevPilot Desktop

## Implementation plan

1. Build the existing Angular workspace with local providers and production optimizations. Keep web deployment independent.
2. Package the SQLite, Git and Codex backend with its own Node runtime. Gate desktop access with a per-launch secret and keep data outside the installation.
3. Use Tauri 2 to own the window and backend lifetime. Package a Windows installer and provide a local development command.
4. Verify the staged backend against a disposable workspace, including session handling, origin restrictions, persistence and shutdown. Leave visual acceptance to the user.

## Windows

Run the private x64 setup executable once, then open **DevPilot** from Start. The installer is unsigned and installs for the current Windows user. It includes Node. A fresh desktop database uses the local username and password `dev` / `dev`. Open Codex and sign in with ChatGPT on the same Windows account for AI work. Git is needed for implementation worktrees. Read-only Brainstorm can use an empty folder.

### Disposable acceptance check

1. Use a fresh desktop profile and an empty temporary project folder. Leave the development database in place. If you intend to import it later, use a separate Windows test account or retain the empty desktop database separately before import.
2. Launch from Start. In a disposable project, save the folder under Codex connection. Open a temporary idea in Brainstorm and ask “Without using tools, what is 31 times 17?”
3. Check that the Codex response on that card contains 527. Close DevPilot, reopen from Start, and check the same card and discussion. A model list alone does not verify a turn.

### Build and backend checks

For building, use Node 24, Rust stable with the MSVC toolchain, Visual Studio C++ Build Tools with a Windows SDK, and WebView2. Run `npm ci` in a fresh checkout.

- To bring existing local projects over, stop the development server and finish any running tasks. Before the first desktop launch, run `node scripts/import-desktop.mjs` from the checkout. This copies the SQLite database, including local account and integration records. It refuses to overwrite an existing desktop database. Both copies still refer to the same repositories. Avoid running jobs in both copies. Hosted data, browser preferences and external files are outside this import.
- Double-click `start-desktop-dev.bat` for a development window. It uses this checkout's `.local\desktop-cargo` and `.local\desktop-rustup` when present, then calls `npm run desktop` with the pinned npm Tauri CLI. No Cargo Tauri subcommand is required. The first debug compile can take several minutes. Keep the launcher open. Angular saves refresh the window after a successful build. Backend edits in dev-server restart the API when idle and reconnect the window with a new session. Stop active previews to let a pending restart proceed. Rust saves trigger a Tauri rebuild and reopen the window. Save drafts before editing and finish active jobs before Rust changes or shutdown. Relaunch for changes to dependencies or launcher scripts.
- **DevPilot Dev** uses loopback port 14244 and a separate profile at `%LOCALAPPDATA%\dev.unidea.devpilot.dev`. A fresh profile uses `dev` / `dev`. The installed app keeps its own profile and port 14243.
- Run `npm run desktop:build` for an unsigned per-user installer in `src-tauri/target/release/bundle/nsis`. The manual Windows workflow also produces an installer artifact once available on GitHub.
- Run `npm run desktop:stage` then `npm run desktop:test` to check the packaged service without opening a window. Close the app first to free port 14243.

The installed app uses a private Node runtime and stores SQLite in `%LOCALAPPDATA%\dev.unidea.devpilot\.local\devpilot.sqlite`. It serves packaged files on loopback with a single-use startup URL. The desktop window has no native command grants. Existing bearer-authenticated MCP requests have their own authentication. Browser-based OAuth registration and consent from outside the desktop session are currently restricted.

For an opt-in real turn, set `DEVPILOT_TEST_CHATGPT=1` for the desktop test process. Set `DEVPILOT_TEST_RUNTIME` to the installed runtime directory to check that copy. The test removes developer tools from the Windows child PATH, uses a disposable SQLite database, verifies the Codex-authored answer and checks the same discussion after restart. It uses ChatGPT quota and may leave a session in local Codex history. It does not exercise the Tauri window. Finish active jobs before closing DevPilot.
