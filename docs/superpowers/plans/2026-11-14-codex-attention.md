# Codex Attention Implementation Plan

**Goal:** Match attention controls to structured response intent.
**Architecture:** Nullable JSON metadata on local codex_runs, validated at final-response ingestion, exposed to Angular.
**Tech stack:** Node, SQLite, Angular.
**Spec:** ../specs/2026-11-14-codex-attention-design.md

- [x] Add backend fixture outcomes and failing tests for questions, proposals, user actions, malformed/legacy results and persisted metadata after restart.
- [x] Add migration and validated structured output, mode-specific guidance and metadata persistence.
- [x] Replace generic attention controls with type-specific buttons and editable suggestions; preserve free text, disabled states and live approval behavior.
- [x] Run backend checks and production build; review diff; hand off in testing assigned to user.

Review focus: old runs have no approval; invalid metadata fails safely; mode switches keep existing behavior; free text is not discarded by shortcuts; persisted attention survives restart and clears on new runs.

Review correction: submit approval/retry intent separately from the user message, validate it against the latest attention kind in the backend, and append its plain-text context after the 10000-character reply validation. Backend regression covers full-length replies without losing user text.
