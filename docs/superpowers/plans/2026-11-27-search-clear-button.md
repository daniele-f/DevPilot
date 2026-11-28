# Search Clear Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Refine the shared live story search with an accessible inside-field clear button, a wider field, and no adjacent refresh button.

**Architecture:** Keep query state and filtering in the existing board. Let `StorySearch` own the wider bordered field and conditional clear action, while removing the separate refresh control from the board toolbar.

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
- Desktop layout: the field is wider, bordered, and contains the X; no separate refresh button remains beside it.

### Task 1: Refine the shared search toolbar

**Files:**
- Modify: `src/app/ui/board-controls.ts`
- Modify: `src/app/app.html`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `StorySearch.query()` and existing `queryChange` output.
- Produces: a conditional button labeled “Clear search” that emits `''`.

- [ ] Keep the conditional native button after the input, using the existing close icon and `(click)="queryChange.emit('')"`.
- [ ] Make the shared search host a wider bordered field, keep the input flexible, and retain responsive full-width mobile behavior so the X is inside the field.
- [ ] Remove the separate refresh button from the workspace toolbar.
- [ ] Run the production build and static verification.
