# Preview indicator implementation plan

Approved scope: an amber Preview and ticket number badge beside the top-bar project title. Clicking reveals the source card title and Back to main. Browser tab titles are excluded.

Use launcher-supplied identity rather than the currently selected project. Keep normal workspaces unlabelled and project data isolated. Implement inline in the existing workspace to preserve the pending preview/login fixes.

- [x] Add a backend regression for preview identity and absence in the main workspace.
- [x] Pass source ticket number, title and main URL through preview startup to an authenticated context endpoint.
- [x] Add a small keyboard-accessible disclosure component beside the project title, with responsive styles and no tab-title changes.
- [x] Run backend checks, production build and static checks. Do not run frontend suites or browser verification.
- [x] Refresh the diagnostic previews and leave the card Ready for Review with concise user testing steps.
