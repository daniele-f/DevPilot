alter table items add column forked_from_id text references items(id) on delete set null;
alter table items add column forked_from_number integer;
alter table codex_worktrees add column target_path text;
alter table codex_worktrees add column target_item_id text references items(id) on delete set null;
alter table codex_worktrees add column project_target_branch text;
