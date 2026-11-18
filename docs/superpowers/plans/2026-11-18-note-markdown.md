# Note Markdown Implementation Plan

> Implement inline in the existing DevPilot worktree using executing-plans. Design approved on DP #10000061.

**Goal:** Render the approved Markdown set in story notes and Codex messages without changing the editor or stored source.

**Architecture:** Use a maintained Markdown parser with a restricted renderer. Bind generated HTML through Angular sanitization, without trusted-HTML bypasses. Share rendering and styling through `NoteContent`.

**Tech Stack:** Angular, TypeScript, marked.

## Approved design

Support bold, italic, underline using `<u>`, strikethrough, headings, dividers, links, inline/fenced code, ordered/unordered/nested lists, blockquotes, tables, and disabled task checkboxes. Preserve uploaded image links, alt text and captions. Keep the existing editor and original source. No toolbar.

## Constraints and review focus

- Do not run frontend tests or browsers; use builds/static checks and leave visual verification to the user.
- Escape raw HTML except exact underline tags; restrict link protocols and images to existing note-image paths.
- Code must remain literal, including Markdown and HTML inside fences.
- Nested blocks and tables must fit narrow panels and preserve readable spacing.
- Both existing consumers of `dp-note-content` receive the same rendering.

## Tasks

- [x] Add marked dependency and a pure `renderNoteMarkdown(body: string): string` helper in `src/app/ui/note-markdown.ts` with restricted HTML, safe links, and existing image support.
- [x] Replace plain-text note rendering with sanitized HTML binding; put shared content styles in `src/app/ui/note-content.css`, ensuring dynamically inserted elements are styled without global leakage.
- [x] Add a source fixture documenting supported formatting and user checks. Inspect security-sensitive rendering paths and run TypeScript/Angular production build plus `git diff --check`.
- [x] Report exact check results and pending frontend acceptance steps.

## Execution record

Worktree already isolated. Frontend test execution is prohibited by project instructions, overriding TDD test execution. Verification is compilation, static review and user testing.

Implementation uses marked 18.2.1. Task state uses noninteractive checkbox symbols with ARIA state because Angular sanitization removes input elements. Generated images omit the unsupported loading attribute for the same reason. Inline underline syntax is supported; other raw HTML is literal text.

Production build and separation check passed; initial bundle 710.68 kB exceeds the 650 kB warning threshold (below the 1 MB error limit). Independent static review found no blocking issues. Component regression coverage was added but not executed, per frontend-testing ownership. The manual sample is in `docs/note-markdown-example.md`.
