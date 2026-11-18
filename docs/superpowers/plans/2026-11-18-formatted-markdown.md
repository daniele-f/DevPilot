# Direct Formatted Markdown Editing Plan

**Goal:** The user approved editing formatted Markdown directly in every card content text field except the title, including descriptions, notes, acceptance criteria, Codex replies, individual question answers, and general follow-ups/brainstorm replies. Keep plain-text titles, no syntax hints, and full-width editors.

**Latest approved refinement:** Remove all tabs above the input areas, including Write. All seven editors open directly in formatted editing with no mode controls. The earlier mode-switching details below record the previous implementation and are superseded by this refinement. Markdown remains the backing form value and saved/sent format.

Description spacing follow-up: moved the existing 12px label-to-editor margin from the hidden textarea to the visible Markdown field wrapper. This restores the label gap after removal of the mode tabs, without adding duplicate spacing to the backing textarea. User should check spacing in side-panel and fullscreen views.

Editor text-colour follow-up: the base `p` rule assigns muted grey explicitly, overriding the rich editor's inherited foreground. Added `color: inherit` to rich-editor paragraphs so typed content uses the same theme foreground as native inputs (white in dark mode, dark in light mode), including nested paragraphs in lists and Codex replies. Placeholder and disabled-state styling remain distinct. User should confirm the content colour visually.

Saved-note colour clarification: set the read-only `dp-note-content .note-markdown` foreground to muted grey and make its paragraphs inherit that colour, overriding the card's generic white note-paragraph rule. The separate rich-input colour rules remain unchanged. User should compare a saved note with its editor: grey saved body text and normal input foreground while editing.

Latest note-colour refinement supersedes the preceding saved-note clarification: restore the normal foreground (`--text`, white in dark mode) for saved Markdown body text. Explicitly use muted grey for saved-note links and inline/fenced code, which previously used or inherited the primary accent colour. Editable input styling stays unchanged. User should compare body text, links, inline code, and fenced code in the supplied Markdown sample.

Final hyperlink refinement: use the primary accent for saved-note hyperlinks only. Saved-note body text keeps the normal foreground and inline/fenced code remains muted grey. User should check the sample's links, inline code, and code block.

Lighter grey refinement: saved-note code, blockquotes, and image captions now share a scoped secondary colour blended 65% toward the normal foreground. This produces light grey in dark mode while retaining readable theme-aware contrast in light mode. Primary-colour hyperlinks, normal body text, and editable inputs retain their existing colours.

Latest secondary colour: use a midpoint between the previous grey and light grey (32% toward the normal foreground), then mix in 12% muted blue (`#7396c8`). In dark mode this is approximately `#a9aebc`, a medium blue-grey. Applied only to saved-note code, blockquotes, and image captions; hyperlink and body colours remain unchanged.

**Architecture:** Use Tiptap with its Markdown extension, starter kit, tables, task lists, and local note images. Add an adapter directive to existing textareas rather than replace their Angular form bindings. Keep each textarea as the Markdown source and use its existing input, blur, disabled, length-limit, focus, and Ctrl+Enter paths. The field wrapper chooses Write (formatted), Source, or Preview.

**Constraints:** No browsers or frontend test suites. Use production compilation and static checks, then hand interaction and visual checks to the user. Stay in the current isolated worktree. No schema or backend changes.

## Tasks

- [x] Extend the same wrapper and adapter to all three textarea locations in `codex-run-panel.ts`. Keep explicit labels outside the editor wrapper, use an empty-string fallback for unanswered questions, and preserve suggested answer assignments, current send handlers, disabled states, limits, and Ctrl+Enter. Audit all card text-entry locations in `item-panel.ts` and `codex-run-panel.ts`; title remains the only plain-text content field. Build and statically check the expanded integration; user tests new reply/question paths.
- [x] Install pinned Tiptap packages and keep its parsing/rendering policy consistent with the existing safe renderer: only approved link protocols and local note images; raw HTML remains literal except underline.
- [x] Add editor extension configuration in `src/app/ui/rich-markdown.ts`, and textarea adapter in `src/app/ui/rich-markdown-editor.ts`. Preserve exact source on initialization and view switches. Reparse external changes and reset undo history so edits cannot undo into another story or an earlier submitted note. Reject rich transactions exceeding the Markdown source limit, allowing reductions of existing over-limit content. Paste text as Markdown, with HTML stripped through plain-text clipboard access.
- [x] Add a shared editing-mode token and update `markdown-field.ts` to offer Write, Source, and Preview. Activate adapters on the four existing textarea locations in `item-panel.ts`. Add scoped editor styling with minimum writing space, overflow handling, and accessible labels. Keep saving and checklist controls intact.
- [x] Build and statically check the integration. Inspect serialization of supported content, raw HTML handling, unsafe URLs/images, limits, keyboard forwarding, disabled state, external changes, and destruction. Do not run frontend tests.
- [x] Hand off formatting-as-you-type, Source/Preview round trips, saving/reopening, rewrites, drafts, keyboard shortcuts, limits, and narrow/fullscreen layout checks.

## Decisions

- Tiptap supplies editing semantics, selection, undo, and input rules; avoid a custom `contenteditable` implementation.
- Keep Source for exact Markdown and preserve the original string until a rich document edit occurs. Rich edits may normalize Markdown spelling/whitespace while retaining supported meaning.
- Keep the existing safe renderer for read-only previews and saved notes.
- The adapter forwards a rich editor's Ctrl+Enter to the existing textarea handler, avoiding a new save path or changes to unrelated quick-accept behavior.
- Frontend interaction tests remain with the user under AGENTS.md.
- Static review identified Tiptap's lack of escaping for literal paragraph prefixes. A custom paragraph serializer preserves literal headings/list markers/indentation. It also keeps image-only paragraphs valid for inline images. Criteria use their entry identity to reset history after index-tracked removal or replacement.
- Both the Marked instance's `Lexer` constructor and its `lexer()` method use literal-HTML handling, covering Tiptap's nested mixed task/plain-list parsing path. Independent static review confirmed the reported parsing issue is closed.

## Verification and handoff

Final `npm.cmd run build` passed, including production separation verification. `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json` and `git diff --check` passed. The build warns that the initial bundle is 728.80 kB against the 650 kB warning budget, and this worktree has no Supabase configuration. Tiptap remains in the lazy story-panel chunk (740.74 kB raw, 182.88 kB estimated transfer).

No browser interaction or frontend test suites were run. User checks remain pending: bold/list/heading typing shortcuts; Write/Source/Preview switching without losing drafts; saving/reopening descriptions and notes; criterion editing/toggling; Ctrl+Enter; character limits; draft recovery and rewrites; note width and scrolling on narrow/fullscreen layouts. Also check literal Markdown punctuation, tables, task lists, code, and existing note images after editing. Rich edits normalize Markdown formatting; switching views alone preserves source.

Expanded card-field coverage: all eight textarea locations in `item-panel.ts` and `codex-run-panel.ts` were audited. Seven use the rich Markdown adapter; the title alone stays plain text. Added Reply to Codex, individual pending-question answers, and the general follow-up field (including reply paths used in brainstorming). Existing suggested-answer assignments and send handlers remain in place; unanswered questions use an empty-string preview fallback. Labels are outside wrappers so label focus does not interfere with editor controls.

After expanding coverage, production build (including separation verification), TypeScript checking, and whitespace checks passed again. Build warnings remain unchanged: unconfigured Supabase and initial bundle 728.80 kB against a 650 kB warning budget. User should test each Codex reply path, suggested answers followed by edits, switching views, Send reply/Ctrl+Enter, and disabled state while sending.

Write-only refinement: simplified `markdown-field.ts` to a single selected Write control and always-enabled formatted mode. Removed Source/Preview rendering, mode state, and obsolete body bindings from all wrapper usages. The backing textarea/model, formatted editor, save/send actions, and saved-note renderer remain intact. TypeScript and whitespace checks passed. User should confirm only Write appears on every card editor and formatted editing plus save/send and Ctrl+Enter still work.
