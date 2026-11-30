# Tooltips for Disabled Buttons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make disabled buttons explain why their action is unavailable through native tooltip text.

**Architecture:** Reuse the existing shared button styling and native `title` behavior; add reason text at each disabled button call site. Keep the `/ui-showcase` disabled-button sample aligned with the workspace pattern. No new dependency or overlay component is needed.

**Tech Stack:** Angular inline templates, shared `src/styles.css`, existing UI showcase.

**Spec:** Story #10000167 — Tooltips for Disabled Buttons.

## Global Constraints

- Do not change enabled-button behavior.
- Preserve native disabled semantics.
- Do not run frontend test suites or browser verification; user owns those checks.

## Review Focus

- Busy/loading states explain that the action is unavailable while work is in progress.
- Missing prerequisites explain the specific prerequisite rather than only saying “disabled”.
- Static showcase content demonstrates the same user-facing reason pattern.

### Task 1: Add disabled-button reason text

**Files:**
- Modify: affected templates under `src/app/ui/` containing disabled buttons.
- Modify: `src/app/ui/ui-showcase.html`.

- [ ] Add a `title` binding or literal to every in-scope disabled button with concise reason text matching its disabled condition.
- [ ] Keep existing click handlers, disabled expressions, labels, and enabled behavior unchanged.
- [ ] Update the showcase disabled sample to include an explanatory tooltip.
- [ ] Run a static scan to confirm disabled buttons have tooltip text and inspect the diff for unrelated changes.

### Task 2: Verify the implementation

- [ ] Run the permitted production build.
- [ ] Run permitted backend/static checks if available; do not run frontend test suites.
- [ ] Report frontend interaction and visual verification as pending user checks.
