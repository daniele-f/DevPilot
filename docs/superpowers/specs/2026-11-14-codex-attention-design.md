# Context-sensitive Codex attention

Requested behavior: questions show suggested answers; only proposals show approval; requested user actions show a retry button. Always retain free text. Suggestions fill the reply box for editing before submission.

## Approach
Persist explicit attention metadata with each finished run and include it in the structured Codex output. Do not infer intent from prose or keywords: that alternative can falsely approve a question or blocker. Use question, proposal, action_required and null for review or unknown legacy responses. Options carry plain label/value text, never executable actions. Keep live permission approvals separate. Preserve thread resumption, brainstorming lanes and user-owned frontend verification.

## Interaction
Questions: suggested answers plus Send reply. Proposals: Approve proposal plus a free-text way to request changes. User actions: I've done this. Retry plus free text. Generic legacy replies: free text only. Preserve the explicit Start working on this shortcut for brainstorming without a redundant Brainstorm button in the attention section. Approval/retry includes any typed context.

## Checks
Backend regressions cover metadata, persistence, malformed/legacy fallback, subsequent replies, review and live permissions. Production build checks templates and types. No frontend suites or browser verification.
