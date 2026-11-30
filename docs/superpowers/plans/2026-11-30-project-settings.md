# Project Settings Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement the approved sidebar design in the attached worktree.

**Goal**  
Give each project a dedicated settings view and keep the existing profile Settings page for device-wide preferences.

**Architecture**  
Reuse the deferred Angular settings component and the workspace's animated sidebar. The app shell chooses the scope and project. Project controls continue using the same project-specific components and APIs.

**Approved design**  
DevPilot card #10000191 and the sidebar mockup selected in chat.

## Tasks

- [x] Define the global and project section lists in `src/app/core/panel-state.ts`. Accept existing saved section identifiers and add General.
- [x] In `src/app/ui/settings-page.ts`, remove the sticky selector and show sections for the current scope. Reuse the Connections panel, model picker, text settings and tool permissions. Add General actions that open the existing rename and delete dialogs.
- [x] In `src/app/app.ts` and `src/app/app.html`, open global Settings from the profile and project settings from the project header. Persist the settings project separately from the board selection. Preserve existing tool permission links and restore the previous board when leaving settings.
- [x] Update restoration assertions for the split, cross-project links, and deletion confirmation scope. Run static checking and the production build. Leave UI testing to the user.
- [x] Add a note and move the card to Ready for Review with the user as next actor.
