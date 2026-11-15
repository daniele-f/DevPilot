# Auto-approve tool permissions

DP #10000074 adds a persistent, off-by-default card toggle and a Tool permissions section with a matching navigation link in the improved Settings page. Show the selected project and keep the project switch scoped to it, following the page's AI connections pattern. Do not place the switch in the rename-project dialog. Naming is provisional: use “Auto-approve tool permissions”.

Project auto-approval forces every existing and future card toggle on and disables editing it. Disabling the project setting restores each card's saved choice and unlocks its toggle. Keep these preferences in the local backend with ownership validation; changing settings must not require a configured code folder.

The card's project-lock explanation includes a normal inline hyperlink to Tool permissions in Settings for that card's project. Primary navigation uses the existing unsaved-edit confirmation. The URL also supports copying or opening in a new tab, selecting an accessible project after workspace loading and scrolling/focusing the section after the deferred Settings page renders.

Only supported command and file-change approval requests are automatically accepted. Record each automatic grant in card notes. Questions, proposals, merges, unsupported requests, sandbox configuration and existing remembered-command grants keep their existing behavior. Settings changes apply to active runs, including outstanding supported approval requests.

Approaches: a run-only switch loses the user's choice; a three-state card override allows exceptions to the requested project-wide rule. Use separate saved card and project switches with project precedence, as selected and refined by the user.

Frontend interaction and visual acceptance belong to the user. Verify backend behavior with Node tests and compile the Angular application without running frontend suites.
