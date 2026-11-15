create table if not exists codex_worktrees (
  item_id text primary key references items(id) on delete cascade,
  project_id text not null references projects(id) on delete cascade,
  root text not null,
  path text not null unique,
  branch text not null,
  target_branch text not null,
  merge_mode text not null default 'managed',
  status text not null default 'working',
  review_head text,
  review_base text
);
