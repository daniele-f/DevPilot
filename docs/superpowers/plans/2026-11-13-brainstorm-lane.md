# Brainstorm Lane Implementation Plan

**Goal:** Add a persisted Brainstorm lane and requirements-only Codex starts.
**Architecture:** Extend shared status lists and database constraints; derive Codex mode from the starting lane and preserve it across handoffs.
**Tech Stack:** Angular, Node, SQLite, Supabase Postgres.
**Spec:** docs/superpowers/specs/2026-11-13-brainstorm-lane-design.md

## Constraints
No browsers or frontend test suites. Preserve unrelated workspace edits. Integration records story notes and handoff.

## Tasks
- [x] Add backend regression coverage for idea starts, brainstorming follow-ups, mode instructions and To Do implementation; observe failure.
- [x] Extend statuses and six-column layout; migrate SQLite and Postgres without losing data.
- [x] Add brainstorming instructions, lane-preserving handoffs and fresh implementation thread after To Do promotion.
- [x] Run backend tests, database checks and production build. Review diff and provide user testing steps.

## Review focus
Existing database upgrade; notes/history preservation; follow-up stays brainstorming; review output cannot promote brainstorm; To Do starts implementation.

## Verification
44 backend tests passed; database checks passed; production build passed with an initial bundle warning (658.78 kB versus 650 kB). Frontend suites and browser verification are reserved for the user.
