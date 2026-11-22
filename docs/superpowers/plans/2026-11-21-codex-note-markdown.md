# Codex note Markdown implementation plan

**Goal:** Make new Codex notes easier to scan using the existing Markdown renderer.

**Approach:** Format generated checklist evidence as a bulleted list under a bold label. Preserve evidence Markdown and indent continuation lines so multiline evidence stays within its criterion. Instruct Codex to use short paragraphs, lists for parallel results and steps, and tables when comparing information. Keep short notes simple. Do not rewrite existing notes or change acceptance attribution.

**Scope:** Backend note generation and run instructions only; no renderer changes or frontend tests.

- [x] Add backend regression coverage for multiple verified criteria, multiline evidence, pending criteria and generated note formatting.
- [x] Update `dev-server/acceptance-checklist.mjs` and `dev-server/codex-runs.mjs`.
- [x] Run focused backend tests and static checks; hand off visual testing to the user.

**Verification:** All 6 checklist/note regression tests and all 50 Codex workflow/command-note tests passed. Both modified backend modules pass `node --check`; `git diff --check` passes. Visual acceptance remains for the user. No frontend tests or browser checks were run.
