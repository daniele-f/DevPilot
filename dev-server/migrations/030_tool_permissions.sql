create table codex_project_permissions (
  project_id text primary key references projects(id) on delete cascade,
  auto_approve integer not null default 0 check(auto_approve in (0,1))
);
create table codex_card_permissions (
  item_id text primary key references items(id) on delete cascade,
  auto_approve integer not null default 0 check(auto_approve in (0,1))
);
