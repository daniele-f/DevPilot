# Automatic story type implementation plan

**Goal:** Include the appropriate existing story type when Codex rewrites card text.

**Architecture:** Extend the existing card_update schema, instructions and field-level optimistic concurrency handling. Keep legacy text-only messages compatible. Use existing workspace writes for history and validation.

**Tech Stack:** Node.js, SQLite, node:test.

## Scope and constraints

Types are idea, feature, bug and task. Both brainstorming and implementation use this flow. Preserve concurrent user edits and completed/archived cards. No browser or frontend test execution.

## Steps

- [x] Add backend tests for type updates, history, repeated values, invalid types, concurrent edits and both message phases/modes; observed four expected failures before implementation.
- [x] Extend schema and instructions, capture type in the run snapshot, and apply validated type with existing concurrency guards.
- [x] Run targeted tests and backend suite; inspect the diff and hand off for user UI testing.

## Verification

Seven targeted tests and all 98 backend tests passed. Node syntax checking and git diff whitespace checking passed. Frontend interaction and visual acceptance remain with the user.

## Review focus

Legacy messages omit type; invalid types must not partially apply text. Concurrent edits must remain protected across repeated updates. Done and archived cards must remain unchanged.
