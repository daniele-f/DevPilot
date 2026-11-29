# Markdown Showcase Implementation Plan

**Goal** Add a direct-link page for checking DevPilot’s Markdown output.

**Architecture** Load a standalone Angular component through the existing showcase bootstrap. Use `NoteContent` to render a sample document and any edits to its source.

**Tech Stack** Angular, TypeScript, and the existing Marked renderer.

- Add `/markdown-showcase` to the showcase routes and set `noindex` on the page.
- Include examples of block and inline formatting, lists, links, tables, code, images, and quoted replies. Let the reviewer edit the source to test an uploaded image from their own workspace.
- Verify with the production build and a diff check. Hand off browser verification through the DevPilot card.
