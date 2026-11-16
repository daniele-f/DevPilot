# Preview Source Story Implementation Plan

**Goal:** Keep approval notices at the top and provide direct navigation to the source story.

**Architecture:** Retain live approval polling. Build a story-number URL from preview context and handle that URL after workspace loading and authentication. Resolve only stories accessible through the repository.

**Tech Stack:** Angular, TypeScript, existing repository and workspace store.

**Spec:** Latest DP #10000073 feedback: exact copy “Your approval is needed on source story”; no jumping to the bottom for approval notices; a button back to the source story. Replace rejected amber colors with existing accent and neutral theme tokens.

- [x] Update preview template, scoped styles, and hover handling; preserve hover behavior for other statuses.
- [x] Add a source-story URL and authenticated startup navigation, including missing-story errors and account-change guards.
- [x] Run production build, preview backend regression and diff checks. Leave browser interaction and visual verification to the user.

