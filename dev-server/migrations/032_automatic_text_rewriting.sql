create table codex_text_settings (
  project_id text primary key references projects(id) on delete cascade,
  automatic_rewriting integer not null default 1 check(automatic_rewriting in (0,1))
);
