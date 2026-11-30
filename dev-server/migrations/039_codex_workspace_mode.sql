alter table codex_runs add column workspace_mode text check(workspace_mode in ('worktree', 'direct'));
