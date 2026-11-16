# Actionable Errors Implementation Plan

> Use superpowers:executing-plans in this chat; design approval authorizes implementation.

**Goal:** Explain failures and recovery consistently, with expandable, copyable diagnostics.

**Architecture:** A pure error formatter produces a readable string with a technical-details section, preserving existing string signals and LocalApiError status compatibility. A shared Angular component separates that section for presentation and supplies recovery guidance for older/raw errors.

**Tech Stack:** Angular, TypeScript; no new dependencies.

**Spec:** ../specs/2026-11-16-actionable-errors.md

## Constraints and review focus

- No browsers or frontend test suites. Compile application and test types; leave interaction checks to the user.
- Preserve 401/403/404 status checks used by existing callers.
- Handle network failures, non-JSON responses, missing routes versus records, and unknown errors without guessing.
- Exclude bodies, query strings and credentials from diagnostics; copy failure must preserve selectable text.
- Keep existing retry/dismiss actions and avoid nested alert regions.

## Tasks

- [x] Add pure error formatting and regression specifications covering statuses, network errors, malformed responses, redaction and unknown failures. Do not execute frontend specs.
- [x] Enrich LocalApi failures with method, safe path and status; preserve LocalApiError identity.
- [x] Add ErrorNotice with collapsed native details and copy feedback; integrate every existing error alert and Codex preview/run failure.
- [x] Compile application and specs, run diff checks, inspect coverage of error surfaces, and hand card to user in Ready for Review with manual steps.

## Verification record

Application Angular compilation, test-file TypeScript checking and diff checks passed. Production build and separation verification passed, with an initial bundle warning (~8 KB above the 650 KB warning budget). Frontend specs were added and type-checked but not executed, per project instructions. Independent code review found header redaction and stale-run recovery issues; both were corrected with regression specs. No browser or visual verification was performed.
