# Search Clear Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add an accessible clear button to the shared live story search.

**Architecture:** Keep query state and filtering in the existing board. Add only the conditional clear action to `StorySearch`, reusing the shared icon and styles.

**Tech Stack:** Angular standalone components, TypeScript, shared CSS.

**Spec:** `docs/superpowers/specs/2026-11-27-search-clear-button-design.md`

## Global Constraints

- Do not change search matching behavior.
- Reuse shared definitions in `src/app/ui` and `src/styles.css`.
- Do not run frontend test suites; frontend interaction and visual checks are user-owned.

## Review Focus

- Empty query: no clear button is rendered.
- Non-empty query: clear button is rendered with an accessible name.
- Clear activation: emits an empty query and restores unfiltered results through the existing binding.
- Keyboard use: native button semantics keep the action focusable and activatable.

### Task 1: Add the shared search clear control

**Files:**
- Modify: `src/app/ui/board-controls.ts`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `StorySearch.query()` and existing `queryChange` output.
- Produces: a conditional button labeled “Clear search” that emits `''`.

- [ ] Add the conditional native button after the input, using the existing close icon and `(click)="queryChange.emit('')"`.
- [ ] Add shared styles for the clear button so it matches the compact search control and remains usable on mobile.
- [ ] Run the production build and static verification.
