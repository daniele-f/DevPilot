# Past Brainstorm Discussions Implementation Plan

**Goal** — Give each Past discussions entry its own row in the Brainstorm workspace.

1. Add a regression spec in `codex-run-panel.spec.ts` for separate rows with timestamps and Open or Closed status, and for changing the current conversation by selecting a row.
2. In `codex-run-panel.ts`, wrap the existing discussion buttons in a semantic list. Keep the existing disclosure, ordering, timestamp, and thread selection behavior.
3. In `src/styles.css`, space rows vertically and let button labels wrap in narrow panels. Keep the existing shared text-button styling.
4. Run static checks and the production build. Leave the frontend suite and visual and interaction checks to the story reviewer.

## Release regression follow-up

1. Supply both discussions through the mocked list and detail endpoints so the workspace refresh and the spec use the same data.
2. Wait for the thread to load, render, and assert the current marker on the live rows before and after the click. Keep the product code unchanged unless evidence points to a product defect.
